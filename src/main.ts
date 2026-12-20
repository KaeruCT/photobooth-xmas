import { reportFailure, setMonitoringState, type FailureOperation } from './monitoring';
import './style.css';
import { loadAssets, type LoadedAssets } from './assets';
import { renderPhoto, photoSize, type RenderSelections } from './render/compositor';
import type { Point } from './render/props';
import { loadModels, closeModels, type Models } from './vision';
import { Generation, FrameGate } from './lifecycle';
import { savePhoto } from './share';
import { installAdultRefresh } from './adult-refresh';

let workerRegistration: Promise<ServiceWorkerRegistration | undefined> | undefined;
function registerWorker(): Promise<ServiceWorkerRegistration | undefined> {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return Promise.resolve(undefined);
  if (!workerRegistration) {
    workerRegistration = navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { updateViaCache: 'none' });
    // A transient registration failure must not permanently disable adult retries.
    void workerRegistration.catch(() => { workerRegistration = undefined; });
  }
  return workerRegistration;
}
void registerWorker().catch(error => reportFailure('update', error));

const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const video = el<HTMLVideoElement>('video'), view = el<HTMLCanvasElement>('view');
const start = el<HTMLButtonElement>('start'), shutter = el<HTMLButtonElement>('shutter');
const review = el<HTMLImageElement>('review'), keep = el<HTMLButtonElement>('keep');
const status = el('status'), choices = el('choices'), categories = el('categories');
const actions = el('review-actions');
const camera = document.createElement('canvas'), inference = document.createElement('canvas');
const mask = document.createElement('canvas'), rawMask = document.createElement('canvas');
const capture = document.createElement('canvas');
const frozenCamera = document.createElement('canvas');
const generation = new Generation();
let models: Models | null = null, stream: MediaStream | null = null, assets: LoadedAssets;
let state: 'start' | 'loading' | 'live' | 'encoding' | 'review' | 'sharing' = 'start';
let maskPixels: ImageData | null = null;
let lastInferenceAt = -Infinity;
let landmarks: Point[][] = [], gate = new FrameGate(), raf = 0, action = 0;
let photo: File | null = null, photoURL = '', audio: AudioContext | null = null;
let selected = defaults();
let category: 'backgrounds' | 'props' | 'single' | 'group' | null = null;
function defaults(): RenderSelections { return { background: 'none', prop: 'none', cutout: 'none' }; }
function controls() {
  setMonitoringState(state);
  for (const button of categories.querySelectorAll<HTMLButtonElement>('button')) button.setAttribute('aria-pressed', String(button.dataset.category === category));
  document.querySelector('.booth')!.setAttribute('data-state', state);
  el('busy').hidden = !['loading', 'encoding', 'sharing'].includes(state);
  start.setAttribute('aria-busy', String(state === 'loading'));
  start.hidden = state !== 'start' && state !== 'loading';
  start.disabled = state === 'loading';
  shutter.disabled = state !== 'live';
  shutter.hidden = !['live', 'encoding'].includes(state);
  categories.hidden = state !== 'live';
  for (const button of categories.querySelectorAll('button')) button.disabled = state !== 'live';
  choices.hidden = state !== 'live' || !category;
  actions.hidden = state !== 'review' && state !== 'sharing';
  keep.disabled = state !== 'review';
  el<HTMLButtonElement>('retake').disabled = state !== 'review';
}
function clearError() { el('error').hidden = true; el('error-message').textContent = ''; }
function showError(message: string) {
  status.textContent = message; el('error-message').textContent = message; el('error').hidden = false;
}
el('retry').onclick = () => { clearError(); if (state === 'start') void begin(); else if (state === 'live') void shoot(); };
function discard() {
  photo = null;
  if (photoURL) URL.revokeObjectURL(photoURL);
  photoURL = ''; review.removeAttribute('src'); review.hidden = true;
  view.hidden = false;
}
function reset() {
  clearError();
  action++; discard(); category = null;
  state = models && stream ? 'live' : 'start';
  status.textContent = state === 'live' ? 'Pick some magic. Strike a pose!' : 'Ready when you are!';
  controls();
}
function cleanup() {
  generation.next(); action++; cancelAnimationFrame(raf);
  closeModels(models); models = null;
  stream?.getTracks().forEach(track => track.stop()); stream = null; video.srcObject = null;
  void audio?.close(); audio = null;
  discard(); landmarks = []; selected = defaults(); category = null; state = 'start';
  clearError(); status.textContent = 'Ready when you are!'; controls();
}
function beep(frequency: number, duration = .12) {
  if (!audio) return;
  const oscillator = audio.createOscillator(), gain = audio.createGain();
  oscillator.connect(gain); gain.connect(audio.destination);
  oscillator.frequency.value = frequency;
  gain.gain.setValueAtTime(.12, audio.currentTime);
  gain.gain.exponentialRampToValueAtTime(.001, audio.currentTime + duration);
  oscillator.start(); oscillator.stop(audio.currentTime + duration);
}
async function begin() {
  if (state !== 'start') return;
  clearError();
  state = 'loading';
  controls();
  const token = generation.next();
  let operation: FailureOperation = 'camera';
  try {
    audio = new AudioContext(); void audio.resume();
    status.textContent = 'Opening the camera…';
    const acquired = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1600 }, height: { ideal: 1200 } }, audio: false });
    if (!generation.current(token)) { acquired.getTracks().forEach(t => t.stop()); return; }
    stream = acquired; video.srcObject = acquired; await video.play();
    if (!generation.current(token)) return;
    status.textContent = 'Loading our festive magic… first launch takes a moment.';
    // Each initialization owns its result; late completions close rather than publish.
    operation = 'assets';
    const loadedAssets = await loadAssets();
    if (!generation.current(token)) return;
    operation = 'models';
    const loadedModels = await loadModels(() => generation.current(token));
    if (!generation.current(token)) { closeModels(loadedModels); return; }
    assets = loadedAssets; models = loadedModels; gate = new FrameGate();
    state = 'live'; status.textContent = 'Pick some magic. Strike a pose!';
    controls(); loop(); shutter.focus();
  } catch (error) {
    if (generation.current(token)) {
      reportFailure(operation, error);
      cleanup(); showError(`Could not start: ${String(error)}. Check camera permission.`);
    }
  }
}
function drawCamera(target: HTMLCanvasElement, source: CanvasImageSource, width: number, height: number) {
  if (target.width !== width) target.width = width;
  if (target.height !== height) target.height = height;
  const ctx = target.getContext('2d')!;
  ctx.save(); ctx.translate(width, 0); ctx.scale(-1, 1);
  ctx.drawImage(source, 0, 0, width, height);
  ctx.restore();
}
function infer(source: CanvasImageSource, width: number, height: number) {
  // Capture can follow a preview inference within the same clock tick.
  const now = Math.max(performance.now(), lastInferenceAt + 1);
  lastInferenceAt = now;
  const scale = Math.min(1, 480 / Math.max(width, height));
  const w = Math.round(width * scale);
  const h = Math.round(height * scale);
  if (inference.width !== w) inference.width = w;
  if (inference.height !== h) inference.height = h;
  inference.getContext('2d')!.drawImage(source, 0, 0, w, h);
  landmarks = models!.landmarker.detectForVideo(inference, now).faceLandmarks;
  if (selected.background === 'none') return;
  const result = models!.segmenter.segmentForVideo(inference, now);
  try {
    const confidence = result.confidenceMasks?.[0];
    if (!confidence) { mask.getContext('2d')!.clearRect(0, 0, mask.width, mask.height); return; }
    if (rawMask.width !== confidence.width || rawMask.height !== confidence.height || !maskPixels) {
      rawMask.width = confidence.width; rawMask.height = confidence.height;
      maskPixels = rawMask.getContext('2d')!.createImageData(rawMask.width, rawMask.height);
    }
    const ctx = rawMask.getContext('2d')!, pixels = maskPixels;
    const values = confidence.getAsFloat32Array();
    for (let i = 0; i < values.length; i++) {
      pixels.data[i*4] = pixels.data[i*4+1] = pixels.data[i*4+2] = 255;
      pixels.data[i*4+3] = Math.round(Math.max(0, Math.min(1, values[i])) * 255);
    }
    ctx.putImageData(pixels, 0, 0);
    if (mask.width !== rawMask.width) mask.width = rawMask.width;
    if (mask.height !== rawMask.height) mask.height = rawMask.height;
    const dest = mask.getContext('2d')!;
    dest.setTransform(1, 0, 0, 1, 0, 0);
    dest.clearRect(0, 0, mask.width, mask.height);
    dest.translate(mask.width, 0); dest.scale(-1, 1); dest.drawImage(rawMask, 0, 0);
  } finally { result.close(); }
}
function render(out: HTMLCanvasElement, source: HTMLVideoElement | HTMLCanvasElement = video, full = false) {
  const width = source instanceof HTMLVideoElement ? source.videoWidth : source.width;
  const height = source instanceof HTMLVideoElement ? source.videoHeight : source.height;
  const scale = full ? 1 : Math.min(1, 960 / width);
  const w = Math.round(width * scale);
  const h = Math.round(height * scale);
  const size = photoSize(w, h, selected.cutout !== 'none');
  if (out.width !== size.width) out.width = size.width;
  if (out.height !== size.height) out.height = size.height;
  drawCamera(camera, source, w, h);
  renderPhoto(out, { camera, mask, landmarks, selections: selected, assets });
}
function loop() {
  if (!models) return;
  try {
    if (state === 'live' && video.videoWidth && gate.accept(video.currentTime, performance.now())) {
      infer(video, video.videoWidth, video.videoHeight);
      render(view);
    }
  } catch (error) {
    reportFailure('effects', error);
    cleanup(); showError(`Camera effects stopped: ${String(error)}.`); return;
  }
  raf = requestAnimationFrame(loop);
}
const selectionKey = { backgrounds: 'background', props: 'prop', single: 'cutout', group: 'cutout' } as const;
function showChoices() {
  choices.replaceChildren();
  for (const button of categories.querySelectorAll<HTMLButtonElement>('button')) button.setAttribute('aria-pressed', String(button.dataset.category === category));
  if (!category) { controls(); return; }
  const key = selectionKey[category];
  const items = category === 'single' || category === 'group'
    ? assets.manifest.cutouts.filter(item => item.id === 'none' || item.category === category)
    : assets.manifest[category];
  for (const item of items) {
    const button = document.createElement('button');
    button.setAttribute('aria-label', item.name ?? item.id.replaceAll('-', ' '));
    button.setAttribute('aria-pressed', String((selected[key] ?? 'none') === item.id));
    const src = item.thumb ?? ('src' in item ? item.src : null);
    if (src) { const image = document.createElement('img'); image.src = src; image.alt = ''; button.append(image); }
    else { const image = document.createElement('img'); image.src = `/icons/${item.id === 'blur' ? 'cloud-fog' : 'ban'}.svg`; image.alt = ''; button.append(image); }
    button.onclick = () => {
      if (state !== 'live') return;
      selected[key] = item.id;

      const chosenCategory = category;
      category = null; controls();
      categories.querySelector<HTMLButtonElement>(`[data-category="${chosenCategory}"]`)?.focus();
    };
    choices.append(button);
  }
  controls();
}
async function shoot() {
  if (state !== 'live') return;
  clearError(); state = 'encoding'; category = null; controls();
  const token = ++action;
  try {
    // Freeze unmirrored pixels once. Both models and the mirrored compositor
    // consume this exact full-resolution snapshot, never a later video frame.
    frozenCamera.width = video.videoWidth;
    frozenCamera.height = video.videoHeight;
    frozenCamera.getContext('2d')!.drawImage(video, 0, 0);
    infer(frozenCamera, frozenCamera.width, frozenCamera.height);
    render(capture, frozenCamera, true);
    beep(180, .25);
    const stage = view.parentElement!;
    stage.classList.remove('flash');
    void stage.offsetWidth;
    stage.classList.add('flash');
    const blob = await new Promise<Blob>((resolve, reject) => {
      capture.toBlob(result => {
        if (result) resolve(result);
        else reject(new Error('PNG encoding returned no image'));
      }, 'image/png');
    });
    if (token !== action) return;
    photo = new File([blob], `festive-${Date.now()}.png`, { type: 'image/png' });
    photoURL = URL.createObjectURL(photo);
    review.src = photoURL;
    review.hidden = false;
    view.hidden = true;
    state = 'review';
    status.textContent = 'Keep this one? ✓ opens Save Image in the share sheet.';
    controls();
    keep.focus();
  } catch (error) {
    if (token !== action) return;
    reportFailure('capture', error);
    discard();
    view.parentElement!.classList.remove('flash');
    state = models && stream ? 'live' : 'start';
    showError(`Photo failed: ${String(error)}. Please try again.`);
    controls();
    if (state === 'live') shutter.focus();
    else start.focus();
  }
}
start.onclick = () => void begin(); shutter.onclick = () => void shoot();
categories.onclick = event => {
  if (state !== 'live') return;
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button');
  if (!button) return;
  const next = button.dataset.category as typeof category;
  category = category === next ? null : next;
  showChoices();
};
el('retake').onclick = () => { reset(); shutter.focus(); };
keep.onclick = () => {
  if (state !== 'review' || !photo) return;
  state = 'sharing'; controls();
  const token = action, file = photo;
  // Called before any await, preserving iOS user activation. File already exists.
  void savePhoto(file, navigator, () => {
    if (token !== action) return;
    const downloadURL = URL.createObjectURL(file);
    const link = document.createElement('a'); link.href = downloadURL; link.download = file.name;
    document.body.append(link); link.click(); link.remove();
    window.setTimeout(() => URL.revokeObjectURL(downloadURL), 30_000);
  }).then(result => {
    if (token !== action) return;
    if (result === 'cancelled') { state = 'review'; controls(); }
    else { reset(); status.textContent = result === 'downloaded' ? 'Photo downloaded. An adult can save it from Downloads.' : 'Lovely! Ready for another?'; }
  }).catch(error => {
    reportFailure('share', error);
    if (token !== action) return;
    state = 'review'; controls(); showError('Could not save. Please try again.');
  });
};
document.addEventListener('contextmenu', event => event.preventDefault());
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return;
  if (state === 'sharing') {
    // Native share sheets may hide Safari. Release live resources but retain the
    // prepared photo, so cancelling the sheet still returns to this review.
    generation.next(); cancelAnimationFrame(raf);
    closeModels(models); models = null;
    stream?.getTracks().forEach(track => track.stop()); stream = null;
    video.srcObject = null; void audio?.close(); audio = null;
  } else cleanup();
});
window.addEventListener('pagehide', cleanup);
installAdultRefresh({ registration: registerWorker, ready: cleanup });
controls();
