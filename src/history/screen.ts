// "Your games", and the little summary shown before a game starts.
import type { Disposer, GameId, GameManifest } from '../contracts/game';
import type { GameResult } from '../contracts/result';
import type { AppServices } from '../contracts/services';
import { button } from '../ui/components';
import { el } from '../ui/dom';
import { addTallies, endingText, gameStats, isResult, newestFirst, scoreText, settingStats, valueText, winRateText } from './stats';
import type { GameStats, SettingStats, Tally } from './stats';

/** How many recent games are shown at first, and added by each press of the button. */
export const RECENT_STEP = 20;

export async function allResults(app: AppServices): Promise<GameResult[]> {
  return (await app.platform.storage.entries('results')).map(([, value]) => value).filter(isResult);
}

/** DD/MM/YYYY, in the local time of the day it was. */
export function dateText(at: number, offsetMinutes: number): string {
  const d = new Date(at + offsetMinutes * 60000);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(d.getUTCDate())}/${two(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
}

/** Played, won, lost and the win rate, side by side. */
const tallyRow = (tally: Tally): HTMLElement =>
  el(
    'div',
    { class: 'history-tally' },
    el(
      'dl',
      {},
      ...([['Played', String(tally.played)], ['Won', String(tally.won)], ['Lost', String(tally.lost)], ['Win rate', winRateText(tally)]] as const).map(([label, value]) =>
        el('div', {}, el('dt', { text: label }), el('dd', { text: value })),
      ),
    ),
    tally.left > 0 ? el('p', { text: `${tally.left} more left early` }) : null,
  );

const bestList = (stats: SettingStats): HTMLElement | null =>
  stats.bests.length === 0
    ? null
    : el(
        'dl',
        { class: 'history-bests' },
        ...stats.bests.map((best) =>
          el('div', {}, el('dt', { text: best.measure.label }), el('dd', { text: valueText(best.measure, best.value) })),
        ),
      );

function gameCard(stats: GameStats): HTMLElement {
  const { manifest } = stats;
  return el(
    'section',
    { class: 'history-game', 'data-game': manifest.id },
    el('header', {}, el('span', { class: 'history-art', 'aria-hidden': 'true', html: manifest.tileArt }), el('h3', { text: manifest.name })),
    ...stats.settings.map((setting) =>
      el(
        'div',
        { class: 'history-setting', 'data-setting': setting.settingKey },
        stats.namesSettings ? el('h4', { text: manifest.settingLabel(setting.settingKey) }) : null,
        tallyRow(setting),
        bestList(setting),
      ),
    ),
  );
}

function recentRow(app: AppServices, result: GameResult, today: string, yesterday: string, names: Set<GameId>): HTMLElement {
  const manifest: GameManifest | undefined = app.games.find((game) => game.id === result.gameId);
  const date = dateText(result.endedAt, result.utcOffsetMinutes ?? 0);
  const setting = manifest && names.has(manifest.id) ? manifest.settingLabel(result.settingKey) : '';
  return el(
    'li',
    { class: `history-row${result.ending === 'won' ? ' is-won' : ''}` },
    el(
      'span',
      { class: 'history-what' },
      el('strong', { text: manifest?.name ?? result.gameId }),
      el('span', { text: [setting, date === today ? 'Today' : date === yesterday ? 'Yesterday' : date].filter(Boolean).join(' · ') }),
    ),
    el(
      'span',
      { class: 'history-how' },
      el('span', { class: 'history-ending', text: endingText(result) }),
      el('span', { text: scoreText(manifest, result) }),
    ),
  );
}

function emptyPanel(app: AppServices): HTMLElement {
  return el(
    'div',
    { class: 'history-empty' },
    el('div', { class: 'history-empty-art', 'aria-hidden': 'true' }, ...app.games.filter((g) => g.status === 'ready').slice(0, 3).map((g) => el('span', { html: g.tileArt }))),
    el('h2', { text: 'Nothing here yet' }),
    el('p', { text: 'Once you’ve finished a game, it will be listed here, along with your best ones.' }),
    button({ label: 'Choose a game', look: 'primary', id: 'choose', onPress: () => app.go('home') }),
  );
}

export function mountHistoryScreen(app: AppServices, element: HTMLElement): Disposer {
  let gone = false;
  const root = el('div', { class: 'history' });
  element.append(root);

  void (async () => {
    let results: GameResult[];
    try {
      results = await allResults(app);
    } catch (error) {
      console.warn('history: could not read', error);
      if (!gone) root.append(el('p', { class: 'empty-note', text: 'Your games couldn’t be read just now. Please go home and try again.' }));
      return;
    }
    if (gone) return;
    if (results.length === 0) {
      root.append(emptyPanel(app));
      root.dataset.ready = 'true';
      return;
    }
    const stats = gameStats(app.games, results);
    const named = new Set(stats.filter((s) => s.namesSettings).map((s) => s.manifest.id));
    const recent = newestFirst(results);
    const now = app.platform.now();
    const offset = app.platform.utcOffsetMinutes(now);
    const today = dateText(now, offset);
    const yesterday = dateText(now - 86_400_000, offset);

    const list = el('ul', { class: 'history-recent' });
    let shown = 0;
    const more = button({ label: 'Show more', id: 'show-more', onPress: () => showMore() });
    const showMore = () => {
      const next = recent.slice(shown, shown + RECENT_STEP);
      shown += next.length;
      list.append(...next.map((result) => recentRow(app, result, today, yesterday, named)));
      more.hidden = shown >= recent.length;
    };
    showMore();

    root.append(
      ...(stats.length > 1 ? [el('section', { class: 'history-game history-all' }, el('h3', { text: 'All your games' }), tallyRow(addTallies(stats)))] : []),
      el('div', { class: 'history-games' }, ...stats.map(gameCard)),
      el('h2', { text: 'Recent games' }),
      list,
      el('div', { class: 'history-more' }, more),
    );
    root.dataset.ready = 'true';
  })();

  return () => {
    gone = true;
  };
}

export function mountSummary(app: AppServices, element: HTMLElement, gameId: GameId, settingKey: string): Disposer {
  let gone = false;
  void (async () => {
    const manifest = app.games.find((game) => game.id === gameId);
    if (!manifest) return;
    const results = (await allResults(app)).filter((r) => r.gameId === gameId && r.settingKey === settingKey);
    if (gone || results.length === 0) return;
    const stats = settingStats(manifest, settingKey, results);
    element.append(el('div', { class: 'history-summary' }, tallyRow(stats), bestList(stats)));
  })().catch((error: unknown) => console.warn('history: no summary', error));
  return () => {
    gone = true;
  };
}
