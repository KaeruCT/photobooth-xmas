import { copyFileSync } from 'node:fs';
for (const variant of ['internal', 'nosimd_internal']) {
  for (const extension of ['js', 'wasm']) {
    const name = `vision_wasm_${variant}.${extension}`;
    copyFileSync(`node_modules/@mediapipe/tasks-vision/wasm/${name}`, `public/mediapipe/wasm/${name}`);
  }
}
