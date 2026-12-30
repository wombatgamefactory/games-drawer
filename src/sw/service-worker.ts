// The service worker. The build fills in the two constants (see vite.config.ts) and writes it to
// /games-drawer/sw.js. Other games share this web address, so it touches only caches whose names
// start with "games-drawer-app-" and only requests inside its own scope.
export {};
declare const __PRECACHE__: string[];
declare const __CACHE_VERSION__: string;

const sw = self as unknown as ServiceWorkerGlobalScope;
const PREFIX = 'games-drawer-app-';
const CURRENT = PREFIX + __CACHE_VERSION__;
const scope = new URL(sw.registration.scope);
const HOME = new URL('index.html', scope).href;

sw.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CURRENT);
      // `reload` goes past the browser's own cache, so files can't be a mixture of two versions.
      await cache.addAll(__PRECACHE__.map((path) => new Request(new URL(path, scope), { cache: 'reload' })));
      // Nobody is using an older version on a first visit, so there is nothing to wait for.
      if (!sw.registration.active) await sw.skipWaiting();
    })(),
  );
});

sw.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // Keep one older version, in case another tab is still running it.
      const ours = (await caches.keys()).filter((name) => name.startsWith(PREFIX) && name !== CURRENT);
      await Promise.all(ours.slice(0, -1).map((name) => caches.delete(name)));
      await sw.clients.claim();
    })(),
  );
});

sw.addEventListener('message', (event) => {
  if (event.data === 'games-drawer:take-over') void sw.skipWaiting();
});

sw.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  event.respondWith(answer(request));
});

async function answer(request: Request): Promise<Response> {
  const cache = await caches.open(CURRENT);
  if (request.mode === 'navigate') {
    // Only one page. An unknown address under our scope still opens the app.
    return (await cache.match(HOME)) ?? fetch(request);
  }
  const held = await cache.match(request, { ignoreSearch: true });
  if (held) return held;
  for (const name of await caches.keys()) {
    if (!name.startsWith(PREFIX) || name === CURRENT) continue;
    const older = await (await caches.open(name)).match(request, { ignoreSearch: true });
    if (older) return older;
  }
  return fetch(request);
}
