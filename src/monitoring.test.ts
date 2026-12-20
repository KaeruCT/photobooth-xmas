import { afterEach, describe, expect, it, vi } from 'vitest';
import * as Sentry from '@sentry/browser';
import { initMonitoring, monitoringOptions, replayPrivacy, reportFailure, sanitizeError, setMonitoringState } from './monitoring';

vi.mock('@sentry/browser', () => ({
  init: vi.fn(), isInitialized: vi.fn(() => true), captureException: vi.fn(),
  logger: { error: vi.fn() }, browserTracingIntegration: vi.fn(), replayIntegration: vi.fn(),
}));
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });
function browserRuntime() {
  vi.stubGlobal('navigator', { onLine: false, userAgent: 'Version/18 Safari/605' });
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  vi.stubGlobal('location', { origin: 'https://booth.example' });
}

describe('monitoring configuration', () => {
  it('uses local/production sampling and disables collection of private data', () => {
    // Arrange / Act: compare both environments.
    const local = monitoringOptions({ PROD: false, VITE_SENTRY_DSN: 'dsn' });
    const production = monitoringOptions({ PROD: true });
    // Assert: all automatic collection stays bounded.
    expect(local.sampleRate).toBe(1);
    expect(production.sampleRate).toBe(1);
    expect(production.tracesSampleRate).toBe(.1);
    expect(production.replaysSessionSampleRate).toBe(.1);
    expect(production.replaysOnErrorSampleRate).toBe(.1);
    expect(production.enabled).toBe(false);
    expect(production.environment).toBe('production');
    expect(local.dataCollection).toMatchObject({ userInfo: false, httpBodies: [], stackFrameVariables: false });
    expect(local.maxBreadcrumbs).toBe(0);
    expect(local.tracePropagationTargets).toEqual([]);
    expect(replayPrivacy).toMatchObject({ maskAllText: true, maskAllInputs: true, blockAllMedia: true, networkCaptureBodies: false });
    expect(replayPrivacy.block).toEqual(expect.arrayContaining(['canvas', 'video', '#review', '#view']));
    expect(replayPrivacy.beforeAddRecordingEvent({ type: 5 } as never)).toBeNull();
  });
  it('does not initialize without a DSN', () => {
    // Arrange: omit configuration.
    vi.stubEnv('VITE_SENTRY_DSN', '');
    // Act / Assert: camera startup does not need Sentry.
    initMonitoring();
    expect(Sentry.init).not.toHaveBeenCalled();
  });
  it('removes arbitrary event data and retains source-map coordinates', () => {
    // Arrange: simulate private data on every common error field.
    browserRuntime(); setMonitoringState('review');
    const privateData = 'data:image/png;base64,secret';
    // Act: sanitize an SDK event.
    const event = sanitizeError({ type: undefined, user: { id: 'kid' }, request: { url: privateData },
      extra: { landmarks: [1, 2], photo: privateData }, breadcrumbs: [{ message: privateData }],
      exception: { values: [{ value: privateData, stacktrace: { frames: [
        { filename: 'https://booth.example/assets/main.js?photo=secret', lineno: 5, colno: 9, vars: { blob: privateData } },
        { filename: 'blob:secret' },
      ] } }] },
    });
    // Assert: no private payload or identity survives.
    expect(JSON.stringify(event)).not.toContain('secret');
    expect(event.user).toBeUndefined();
    expect(event.breadcrumbs).toBeUndefined();
    expect(event.exception?.values?.[0]?.stacktrace?.frames?.[0]).toMatchObject({ filename: 'https://booth.example/assets/main.js', lineno: 5, colno: 9 });
    expect(event.tags).toMatchObject({ app_state: 'review', online: false, standalone: true, safari: true });
    const diagnostic = sanitizeError({ type: undefined, debug_meta: { images: [] },
      exception: { values: [{ type: 'NotAllowedError', value: 'Permission denied' }] } });
    expect(diagnostic.exception?.values?.[0]).toMatchObject({ type: 'NotAllowedError', value: 'Permission denied' });
    expect(diagnostic.debug_meta).toEqual({ images: [] });
  });
  it('sanitizes messages from the removed verification trigger', () => {
    // Arrange: use the former development verification message.
    browserRuntime();
    // Act: sanitize it like any other unknown message.
    const event = sanitizeError({ type: undefined,
      exception: { values: [{ type: 'Error', value: 'Sentry test error 1796846400000' }] } });
    // Assert: no development-only exception remains.
    expect(event.exception?.values?.[0]?.value).toBe('Photobooth operation failed');
  });
  it('drops arbitrary logs and replaces span attributes', () => {
    // Arrange: prepare hooks and private payloads.
    const options = monitoringOptions({ PROD: false });
    // Act / Assert: arbitrary content never leaves through logs or tracing.
    expect(options.beforeSendLog!({ message: 'data:image/private' } as never)).toBeNull();
    const span = options.beforeSendSpan!({ name: 'blob:private', attributes: { landmarks: [1] }, links: [{ attributes: { photo: 'private' } }] } as never);
    expect(span.name).toBe('app.runtime');
    expect(span.attributes).toEqual({ 'sentry.op': 'app.runtime' });
    expect(span.links).toEqual([]);
  });
  it('reports a caught failure once per operation per minute', () => {
    // Arrange: simulate a repeated frame failure.
    vi.spyOn(Date, 'now').mockReturnValue(100_000);
    vi.mocked(Sentry.captureException).mockClear();
    // Act: report twice.
    reportFailure('effects', new Error('model failed'));
    reportFailure('effects', new Error('model failed'));
    // Assert: one report, without attached objects.
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
    expect(Sentry.captureException).toHaveBeenCalledWith(expect.any(Error), { tags: { operation: 'effects' } });
  });
});
