// The pictures that are uncovered: the starter set, or the family's own photos once the family code has
// been entered. The code is checked here and then forgotten; only a key that can't be read out is kept
// (see vault.ts). Nothing in this folder writes the code anywhere or logs anything.
import type { CreatePhotos } from '../contracts/services';
import { checkCode, codeInAddress } from './code';
import type { CodeCheck } from './code';
import { mountPanel, mountWelcomePanel, TURNED_ON } from './panels';
import type { Entered } from './panels';
import { createStarters } from './starter';
import { createVault } from './vault';
import type { UnlockResult } from './vault';
import './photos.css';

const WHICH = ['first', 'second', 'third', 'fourth', 'fifth'];

function slipMessage(check: Extract<CodeCheck, { ok: false }>): string {
  switch (check.problem) {
    case 'empty':
      return 'Type the family code first.';
    case 'letters':
      return 'The code is made of letters only. Please check what you typed.';
    case 'short':
      return `That’s ${check.count} letters, and the code has 20. Please look for a missing one.`;
    case 'long':
      return `That’s ${check.count} letters, and the code has 20. Please look for an extra one.`;
    case 'swap':
      return 'Two letters may have changed places. Please check the code again.';
    case 'slip':
      return check.group
        ? `There’s a small slip somewhere. Please check the ${WHICH[check.group - 1]} group of four letters first.`
        : 'There’s a small slip somewhere. Please check the code again.';
  }
}

const FAILED: Record<Extract<UnlockResult, { ok: false }>['reason'], string> = {
  wrong: 'That code didn’t open the family photos. Please check it against the one you were given.',
  offline: 'The photos can’t be reached just now. Check the internet and try again.',
  none: 'There are no family photos to open yet. Please try again another day.',
  damaged: 'The family photos couldn’t be read just now. Please try again later.',
  unsupported: 'This browser can’t open family photos. Please use Safari.',
};

/** After the first screen is up: drawing a screen puts away any message already showing. */
function whenDrawn(run: () => void): void {
  const root = typeof document === 'undefined' ? null : document.documentElement;
  if (!root || root.classList.contains('is-ready')) return run();
  const watcher = new MutationObserver(() => {
    if (!root.classList.contains('is-ready')) return;
    watcher.disconnect();
    run();
  });
  watcher.observe(root, { attributeFilter: ['class'] });
}

export const createPhotos: CreatePhotos = (app) => {
  const { platform, ui } = app;
  const base = import.meta.env.BASE_URL;
  const starters = createStarters(base);
  const vault = createVault(platform, base);
  /** A code from the address, held in memory only until it has been tried. */
  let waiting: string | null = null;
  let trying = false;
  let restored: Promise<void> | null = null;
  const ready = (): Promise<void> => restored ?? Promise.resolve();

  const say = (message: string, tone: 'good' | 'refuse') => whenDrawn(() => ui.toast(message, { tone }));

  async function enter(typed: string): Promise<Entered> {
    await ready();
    const check = checkCode(typed);
    if (!check.ok) return { ok: false, message: slipMessage(check), group: check.problem === 'slip' ? check.group : null };
    const result = await vault.unlock(check.code);
    return result.ok ? result : { ok: false, message: FAILED[result.reason] };
  }

  async function tryWaiting(): Promise<void> {
    const code = waiting;
    if (code === null || trying) return;
    trying = true;
    try {
      await ready();
      const check = checkCode(code);
      const result = check.ok ? await vault.unlock(check.code) : null;
      // With no connection it is kept, in memory, for when there is one.
      if (result && !result.ok && result.reason === 'offline') {
        say(FAILED.offline, 'refuse');
        return;
      }
      if (waiting === code) waiting = null;
      if (!check.ok) say('The family code in that link isn’t complete. Please type it in Settings.', 'refuse');
      else if (result?.ok) say(platform.install.state === 'ios-safari' ? 'Family photos are on here in Safari. The Home Screen app needs the code typed in once.' : TURNED_ON, 'good');
      else if (result) say(FAILED[result.reason], 'refuse');
    } finally {
      trying = false;
    }
  }

  function takeFromAddress(fragment: string): boolean {
    const code = codeInAddress(fragment);
    if (code === null) return false;
    waiting = code;
    if (restored) void tryWaiting();
    return true;
  }

  return {
    async start() {
      restored = vault.restore();
      await restored;
      const look = () => {
        void tryWaiting();
        void vault.sync();
      };
      platform.onOnlineChange((online) => online && look());
      platform.onVisibilityChange((visible) => visible && look());
      if (typeof window !== 'undefined') {
        // A link followed while the app is already open changes the address without starting it again.
        const fromAddress = () => {
          const fragment = window.location.hash.slice(1);
          if (fragment && !fragment.startsWith('/') && takeFromAddress(fragment)) {
            window.history.replaceState(null, '', window.location.pathname + window.location.search);
          }
        };
        window.addEventListener('popstate', fromAddress);
        window.addEventListener('hashchange', fromAddress);
      }
      // Neither of these is waited for: start-up never waits for the network.
      look();
    },
    takeFromAddress,
    get source() {
      return vault.list() ? 'family' : 'starter';
    },
    async list() {
      await ready();
      const family = vault.list();
      return family?.length ? family : starters.list();
    },
    async load(id) {
      try {
        await ready();
        const family = await vault.load(id);
        return family === undefined ? await starters.load(id) : family;
      } catch {
        return null;
      }
    },
    onChange: (listener) => vault.onList(listener),
    mountSettings: (element) => mountPanel(app, vault, enter, element),
    // Asked only in the Home Screen app, where the code is worth typing: what is typed in a Safari tab
    // doesn't carry over to it.
    mountWelcome(element) {
      if (platform.install.state !== 'installed' || vault.list() || waiting !== null) return null;
      return mountWelcomePanel(enter, element, (message, good) => ui.toast(message, { tone: good ? 'good' : 'refuse' }));
    },
  };
};
