import { defineConfig, loadEnv } from 'vite';
import { sentryVitePlugin } from '@sentry/vite-plugin';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';

function sourceRelease() {
  const hash = createHash('sha256');
  for (const file of readdirSync('src', { recursive: true }).filter(file => /\.(ts|css)$/.test(file)).sort()) {
    hash.update(file); hash.update(readFileSync(`src/${file}`));
  }
  let commit = 'local';
  try { commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim(); } catch {}
  return `xmas-photobooth@${commit}-${hash.digest('hex').slice(0, 12)}`;
}
import { VitePWA } from 'vite-plugin-pwa';
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const release = env.VITE_SENTRY_RELEASE || sourceRelease();
  return {
  define: { 'import.meta.env.VITE_SENTRY_RELEASE': JSON.stringify(release) },
  build: { sourcemap: 'hidden' },
  plugins: [VitePWA({
    // Do not activate a new worker in the middle of a photo session.
    registerType: 'prompt',
    // main.ts owns registration; only the confirmed adult shortcut activates updates.
    injectRegister: false,
    includeAssets: ['icons/*.svg', 'assets.json', 'assets/**/*', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png', 'mediapipe/**/*'],
    manifest: {
      name: 'Festive Photo Booth', short_name: 'Festive Booth', start_url: '/',
      display: 'standalone', theme_color: '#103d31', background_color: '#103d31',
      icons: [
        { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
        { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      ],
    },
    workbox: { globIgnores: ['**/*.map'], maximumFileSizeToCacheInBytes: 20_000_000, cleanupOutdatedCaches: true },
  }), ...(process.env.SENTRY_AUTH_TOKEN ? [sentryVitePlugin({
    org: 'andres-villarreal', project: 'xmas-photobooth', authToken: process.env.SENTRY_AUTH_TOKEN,
    release: { name: release }, sourcemaps: { delete: true }, telemetry: false,
  })] : [])],
};
});
