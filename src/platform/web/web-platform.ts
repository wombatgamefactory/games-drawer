// The browser version of the platform interface.
import type { InstallInfo, Platform } from '../../contracts/platform';
import type { AppStorage } from '../../contracts/storage';
import type { Disposer } from '../../contracts/game';
import { createMemoryStorage } from '../memory-storage';
import { createIndexedDbStorage } from './indexed-db';
import { createUpdateControl } from './updates';

/** Long enough for a slow iPad, short enough that a hung database doesn't leave a blank screen. */
const STORAGE_PATIENCE_MS = 5000;

async function openStorage(): Promise<AppStorage> {
  try {
    if (!('indexedDB' in window) || !window.indexedDB) return createMemoryStorage();
    const patience = new Promise<never>((_, reject) => {
      window.setTimeout(() => reject(new Error('Storage did not open in time.')), STORAGE_PATIENCE_MS);
    });
    return await Promise.race([createIndexedDbStorage(window.indexedDB), patience]);
  } catch {
    return createMemoryStorage();
  }
}

/** iPadOS Safari calls itself a Mac, but no Mac has a touch screen. */
export function detectDevice(nav: Pick<Navigator, 'userAgent' | 'platform' | 'maxTouchPoints'>): InstallInfo['device'] {
  if (/iPhone|iPod/.test(nav.userAgent)) return 'iphone';
  if (/iPad/.test(nav.userAgent)) return 'ipad';
  if (/Mac/.test(nav.platform) && nav.maxTouchPoints > 1) return 'ipad';
  return 'other';
}

export function detectInstall(device: InstallInfo['device'], standalone: boolean): InstallInfo['state'] {
  if (standalone) return 'installed';
  return device === 'other' ? 'other' : 'ios-safari';
}

function isStandalone(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function listen(target: EventTarget, types: string[], handler: () => void): Disposer {
  for (const type of types) target.addEventListener(type, handler);
  return () => {
    for (const type of types) target.removeEventListener(type, handler);
  };
}

const share: Platform['share'] = async (content) => {
  if (!navigator.share || (content.files && !navigator.canShare?.(content))) return 'unavailable';
  try {
    await navigator.share(content);
    return 'shared';
  } catch (error) {
    return (error as Error).name === 'AbortError' ? 'cancelled' : 'unavailable';
  }
};

export async function createWebPlatform(): Promise<Platform> {
  const storage = await openStorage();
  const device = detectDevice(navigator);

  return {
    kind: 'web',
    storage,
    appVersion: __APP_VERSION__,
    appBuild: __APP_BUILD__,

    now: () => Date.now(),
    utcOffsetMinutes: (at) => -new Date(at).getTimezoneOffset(),
    randomSeed: () => crypto.getRandomValues(new Uint32Array(1))[0]!,
    newId: () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join(''),

    isOnline: () => navigator.onLine,
    onOnlineChange: (listener) => listen(window, ['online', 'offline'], () => listener(navigator.onLine)),
    isVisible: () => document.visibilityState === 'visible',
    onVisibilityChange: (listener) => {
      const stopVisibility = listen(document, ['visibilitychange'], () => listener(document.visibilityState === 'visible'));
      const stopLeaving = listen(window, ['pagehide'], () => listener(false));
      return () => {
        stopVisibility();
        stopLeaving();
      };
    },
    reducedMotion: () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,

    share,
    async saveFile(file) {
      if (device !== 'other') {
        const shared = await share({ files: [file] });
        if (shared === 'shared') return 'saved';
        if (shared === 'cancelled') return 'cancelled';
      }
      try {
        const url = URL.createObjectURL(file);
        const link = document.createElement('a');
        link.href = url;
        link.download = file.name;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
        return 'saved';
      } catch {
        return 'failed';
      }
    },
    pickFile: (accept) =>
      new Promise((resolve) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = accept;
        input.addEventListener('change', () => resolve(input.files?.[0] ?? null));
        input.addEventListener('cancel', () => resolve(null));
        input.click();
      }),
    openEmail: ({ to, subject, body }) => {
      window.location.href = `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    },
    async copyText(text) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        return false;
      }
    },
    restart: () => {
      window.history.replaceState(null, '', window.location.pathname);
      window.location.reload();
    },
    haptic: () => undefined,

    install: {
      device,
      state: detectInstall(device, isStandalone()),
      requestPersistence: async () => {
        try {
          if (await navigator.storage?.persisted?.()) return true;
          return (await navigator.storage?.persist?.()) ?? false;
        } catch {
          return false;
        }
      },
    },
    updates: createUpdateControl(),

    describeDevice: () => ({
      browser: navigator.userAgent,
      device,
      installed: isStandalone(),
      touchPoints: navigator.maxTouchPoints,
      width: window.innerWidth,
      height: window.innerHeight,
      pixelRatio: window.devicePixelRatio,
      language: navigator.language,
      online: navigator.onLine,
      reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      storage: storage.mode,
    }),
  };
}
