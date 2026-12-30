// Service worker registration. A new version downloads quietly and then waits: the shell decides when
// it is safe to change over (never during a game). See src/sw/service-worker.ts for the other half.
import type { UpdateControl } from '../../contracts/platform';

export function createUpdateControl(): UpdateControl {
  const supported = import.meta.env.PROD && 'serviceWorker' in navigator;
  const listeners = new Set<() => void>();
  let registration: ServiceWorkerRegistration | null = null;
  let waiting: ServiceWorker | null = null;
  let reloading = false;

  const found = (worker: ServiceWorker) => {
    waiting = worker;
    for (const listener of listeners) listener();
  };

  const watch = (reg: ServiceWorkerRegistration) => {
    // On a first visit nothing is active yet, and the new worker simply takes charge: not an update.
    if (reg.waiting && reg.active) found(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const installing = reg.installing;
      const replacesAnother = reg.active !== null;
      installing?.addEventListener('statechange', () => {
        if (installing.state === 'installed' && replacesAnother) found(installing);
      });
    });
  };

  return {
    start() {
      if (!supported) return;
      navigator.serviceWorker
        .register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL, updateViaCache: 'none' })
        .then((reg) => {
          registration = reg;
          watch(reg);
          const check = () => {
            if (document.visibilityState === 'visible') reg.update().catch(() => undefined);
          };
          document.addEventListener('visibilitychange', check);
          window.setInterval(check, 60 * 60 * 1000);
        })
        .catch(() => undefined);
    },
    get ready() {
      return waiting !== null;
    },
    onReady(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    apply() {
      if (!waiting || reloading) return;
      reloading = true;
      const reload = () => window.location.reload();
      navigator.serviceWorker.addEventListener('controllerchange', reload, { once: true });
      // If a still newer version has pushed this one aside, a plain reload sorts it out.
      window.setTimeout(reload, 4000);
      (registration?.waiting ?? waiting).postMessage('games-drawer:take-over');
    },
    async offlineReady() {
      if (!supported) return false;
      try {
        await navigator.serviceWorker.ready;
        return (registration ?? (await navigator.serviceWorker.getRegistration()))?.active?.state === 'activated';
      } catch {
        return false;
      }
    },
  };
}
