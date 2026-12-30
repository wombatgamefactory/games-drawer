// Development only: dev/table.html. #cards shows every card; #spider, #freecell and #pyramid show
// layouts; with nothing after the address it is the toy game in demo-game.ts.
import '../styles/tokens.css';
import '../styles/base.css';
import '../styles/components.css';
import '../styles/shell.css';
import '../styles/table.css';
import { cardFaceSvg } from '../cards/face';
import { DEFAULT_SETTINGS } from '../contracts/settings';
import type { SettingsReader } from '../contracts/settings';
import { RANKS, SUITS } from '../engine/cards';
import { createWebPlatform } from '../platform/web/web-platform';
import { CardStage } from '../table/stage';
import { ui } from '../ui/components';
import { el } from '../ui/dom';
import { mountDemo } from './demo-game';
import { EXAMPLES } from './layout-examples';

async function page(): Promise<void> {
  const app = document.getElementById('app')!;
  document.documentElement.classList.add('is-ready');
  if (window.location.hash === '#cards') {
    app.append(
      el(
        'div',
        { style: { display: 'grid', 'grid-template-columns': 'repeat(13, 1fr)', gap: '8px', padding: '12px', background: 'var(--green-6)' } },
        ...SUITS.flatMap((suit) => RANKS.map((rank) => el('div', { style: { background: 'var(--cream-0)', 'border-radius': '8px' }, html: cardFaceSvg(`${rank}${suit}`) }))),
      ),
    );
    return;
  }
  const platform = await createWebPlatform();
  const settings: SettingsReader = { get: (key) => DEFAULT_SETTINGS[key], onChange: () => () => undefined };
  const root = el('div', { class: 'game-root' });
  const example = EXAMPLES[window.location.hash.slice(1)]?.();
  if (example) {
    app.append(el('main', { class: 'screen screen-game' }, el('header', { class: 'game-bar' }, el('h1', { text: 'Layout' })), el('div', { class: 'table' }, root)));
    await new CardStage(root, { layout: example.layout, settings, reducedMotion: () => true }).show(example.piles, { animate: false });
    return;
  }
  const status = el('p', { id: 'demo-status', text: 'playing' });
  app.append(el('main', { class: 'screen screen-game' }, el('header', { class: 'game-bar' }, el('h1', { text: 'Table demo' }), status), el('div', { class: 'table' }, root)));
  mountDemo({
    root,
    game: { runId: 'demo', seed: 7, options: {}, settingKey: 'standard', knownWinnable: false, previous: null, resume: null },
    chrome: { setStatus: () => undefined, setActions: () => undefined, setMenuItems: () => undefined },
    ui,
    settings,
    platform,
    save: () => undefined,
    finish: (report) => {
      status.textContent = `finished: ${report.ending}`;
    },
    askForNewGame: () => undefined,
    dealAgain: () => undefined,
    restarted: () => undefined,
  });
}

void page();
