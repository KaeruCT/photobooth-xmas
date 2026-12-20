import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';

// Real same-origin workers and versioned navigation caches, served only during this test.
// Gates make a premature reload observable, without mocking browser SW APIs.
export async function startRefreshFixture() {
  const html = await readFile(resolve('dist/index.html'), 'utf8');
  let version = 1;
  let installStarted = false, activationStarted = false;
  let releaseInstall!: () => void, releaseActivation!: () => void;
  const installGate = new Promise<void>(resolve => { releaseInstall = resolve; });
  const activationGate = new Promise<void>(resolve => { releaseActivation = resolve; });
  const versionHTML = (number: number) => html.replace('</head>', `<meta name="refresh-fixture-version" content="${number}"></head>`);
  const mime: Record<string, string> = {
    '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css',
    '.json': 'application/json', '.webmanifest': 'application/manifest+json',
    '.svg': 'image/svg+xml', '.png': 'image/png', '.wasm': 'application/wasm',
  };
  const server = createServer((request, response) => {
    void (async () => {
      const url = new URL(request.url!, 'http://fixture.test');
      response.setHeader('Cache-Control', 'no-store');
      if (url.pathname === '/hold-install') {
        installStarted = true;
        await installGate;
        response.end('install allowed');
      } else if (url.pathname === '/hold-activation') {
        activationStarted = true;
        await activationGate;
        response.end('activation allowed');
      } else if (url.pathname === '/sw.js') {
        response.setHeader('Content-Type', 'application/javascript');
        response.end(`
          const version = ${version};
          const cacheName = 'refresh-fixture-' + version;
          self.addEventListener('install', event => event.waitUntil((async () => {
            if (version === 2) await fetch('/hold-install');
            const cache = await caches.open(cacheName);
            await cache.put('/', new Response(${JSON.stringify(versionHTML(version))}, { headers: { 'Content-Type': 'text/html' } }));
          })()));
          self.addEventListener('message', event => {
            if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
          });
          self.addEventListener('activate', event => event.waitUntil((async () => {
            if (version === 2) await fetch('/hold-activation');
            await self.clients.claim();
          })()));
          self.addEventListener('fetch', event => {
            if (event.request.mode === 'navigate') event.respondWith(caches.open(cacheName).then(cache => cache.match('/')));
          });
        `);
      } else {
        const path = url.pathname === '/' ? '/index.html' : url.pathname;
        response.setHeader('Content-Type', mime[extname(path)] ?? 'application/octet-stream');
        response.end(path === '/index.html' ? versionHTML(1) : await readFile(resolve('dist', `.${path}`)));
      }
    })().catch(error => { response.statusCode = 500; response.end(String(error)); });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw Error('Fixture did not bind a TCP port');
  return {
    origin: `http://127.0.0.1:${address.port}`,
    publishUpdate: () => { version = 2; },
    get installStarted() { return installStarted; },
    get activationStarted() { return activationStarted; },
    releaseInstall,
    releaseActivation,
    async close() {
      releaseInstall(); releaseActivation();
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    },
  };
}
