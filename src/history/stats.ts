// What history can say, worked out from the results. Pure: no screen, storage or clock. Everything about
// a game comes from its manifest (its options, setting keys and measures), so a new game needs no change here.
import type { GameId, GameManifest, MeasureSpec } from '../contracts/game';
import type { GameResult } from '../contracts/result';

/** A stored value that is whole enough to be shown. Anything else is passed over. */
export function isResult(value: unknown): value is GameResult {
  const r = value as Partial<GameResult> | null | undefined;
  return (
    !!r && typeof r.id === 'string' && typeof r.gameId === 'string' && typeof r.settingKey === 'string' &&
    typeof r.endedAt === 'number' && !!r.measures && typeof r.measures === 'object'
  );
}

export interface Best {
  measure: MeasureSpec;
  value: number;
}

/** Games played to an end are won or lost: `played` is always the two together. */
export interface Tally {
  played: number;
  won: number;
  lost: number;
  /** Stopped part-way. Neither won nor lost, so kept apart. */
  left: number;
}

export interface SettingStats extends Tally {
  settingKey: string;
  /** The measure that matters most comes first. */
  bests: Best[];
}

export interface GameStats extends Tally {
  manifest: GameManifest;
  /** One for each setting played, in the order the manifest offers them. */
  settings: SettingStats[];
  /** False for a game with only one setting, which needs no name. */
  namesSettings: boolean;
}

const defaultsOf = (manifest: GameManifest): Record<string, string> =>
  Object.fromEntries(manifest.options.map((option) => [option.key, option.default]));

/** Every setting key the manifest can produce by changing one option, in the order of its choices. */
function knownKeys(manifest: GameManifest): string[] {
  const defaults = defaultsOf(manifest);
  const keys = manifest.options
    .filter((option) => option.applies === 'new-game')
    .flatMap((option) => option.choices.map((choice) => manifest.settingKey({ ...defaults, [option.key]: choice.value })));
  return [...new Set(keys.length > 0 ? keys : [manifest.settingKey(defaults)])];
}

const measuresInOrder = (manifest: GameManifest): MeasureSpec[] =>
  [...manifest.measures].sort((a, b) => Number(b.personalBest ?? false) - Number(a.personalBest ?? false));

/** The value of a measure in a result, if that result may be compared by it. */
export function measured(measure: MeasureSpec, result: GameResult): number | null {
  if (measure.winsOnly && result.ending !== 'won') return null;
  const value = result.measures[measure.key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

const beats = (measure: MeasureSpec, a: number, b: number): boolean => (measure.better === 'lower' ? a < b : a > b);

export function bestOf(measure: MeasureSpec, results: readonly GameResult[]): number | null {
  let best: number | null = null;
  for (const result of results) {
    const value = measured(measure, result);
    if (value !== null && (best === null || beats(measure, value, best))) best = value;
  }
  return best;
}

export function tallyOf(results: readonly GameResult[]): Tally {
  const count = (ending: GameResult['ending']) => results.filter((result) => result.ending === ending).length;
  const won = count('won');
  const lost = count('natural');
  return { played: won + lost, won, lost, left: count('early') };
}

export function addTallies(tallies: readonly Tally[]): Tally {
  const sum = (key: keyof Tally) => tallies.reduce((total, tally) => total + tally[key], 0);
  return { played: sum('played'), won: sum('won'), lost: sum('lost'), left: sum('left') };
}

/** "64%". Never 100% with a loss, nor 0% with a win. A dash until a game has been finished. */
export function winRateText({ played, won }: Tally): string {
  if (played === 0) return '–';
  const percent = Math.round((won / played) * 100);
  return `${won === played || won === 0 ? percent : Math.min(99, Math.max(1, percent))}%`;
}

export function settingStats(manifest: GameManifest, settingKey: string, results: readonly GameResult[]): SettingStats {
  const tally = tallyOf(results);
  const bests: Best[] = [];
  for (const measure of measuresInOrder(manifest)) {
    const value = bestOf(measure, results);
    if (value === null) continue;
    // "Fewest cards left: 0" says no more than "Won 3" already has.
    if (!measure.winsOnly && measure.better === 'lower' && value === 0 && tally.won > 0) continue;
    bests.push({ measure, value });
  }
  return { settingKey, ...tally, bests };
}

/** Every game that has been played, in the order of the home screen. */
export function gameStats(games: readonly GameManifest[], results: readonly GameResult[]): GameStats[] {
  const byGame = new Map<GameId, Map<string, GameResult[]>>();
  for (const result of results) {
    let settings = byGame.get(result.gameId);
    if (!settings) byGame.set(result.gameId, (settings = new Map()));
    const list = settings.get(result.settingKey);
    if (list) list.push(result);
    else settings.set(result.settingKey, [result]);
  }
  return games.flatMap((manifest) => {
    const settings = byGame.get(manifest.id);
    if (!settings) return [];
    const known = knownKeys(manifest);
    const rank = (key: string) => (known.indexOf(key) + 1 || known.length + 1);
    const stats = [...settings]
      .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
      .map(([key, list]) => settingStats(manifest, key, list));
    return [
      {
        manifest,
        ...addTallies(stats),
        settings: stats,
        namesSettings: known.length > 1 || stats.length > 1,
      },
    ];
  });
}

/** Newest first. */
export const newestFirst = (results: readonly GameResult[]): GameResult[] => [...results].sort((a, b) => b.endedAt - a.endedAt);

/** "4 min 10 sec" */
export function durationText(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const rest = whole % 60;
  if (hours > 0) return `${hours} hr ${minutes} min`;
  if (minutes === 0) return `${rest} sec`;
  return rest === 0 ? `${minutes} min` : `${minutes} min ${rest} sec`;
}

export function valueText(measure: MeasureSpec, value: number): string {
  if (measure.format === 'duration') return durationText(value);
  if (measure.format === 'points') return `${value} ${value === 1 ? 'point' : 'points'}`;
  return String(value);
}

/**
 * The short score beside a recent game: the game's own words if it has any. Otherwise, two-sided games keep
 * both scores in `highlights`, as `you` and `computer` or `us` and `them`; then a points measure, and then
 * the number of moves.
 */
export function scoreText(manifest: GameManifest | undefined, result: GameResult): string {
  if (manifest?.recentWords) return manifest.recentWords(result);
  const h = (result.highlights ?? {}) as Record<string, unknown>;
  for (const [mine, theirs] of [['you', 'computer'], ['us', 'them']] as const) {
    const a = h[mine];
    const b = h[theirs];
    if (typeof a === 'number' && typeof b === 'number') return `${a} to ${b}`;
  }
  const points = manifest?.measures.find((m) => m.format === 'points');
  const value = points ? result.measures[points.key] : undefined;
  if (typeof value === 'number') return `Score ${value}`;
  const moves = result.moves;
  return typeof moves === 'number' ? `${moves} ${moves === 1 ? 'move' : 'moves'}` : '';
}

export const endingText = (result: GameResult): string =>
  result.ending === 'won' ? 'Won' : result.ending === 'natural' ? 'Lost' : 'Left early';

/**
 * Up to two short facts about a game just ended. `earlier` is every other result of that game at that
 * setting. Nothing is said about a game that was left, or one that didn't better anything.
 */
export function endLines(manifest: GameManifest, result: GameResult, earlier: readonly GameResult[]): string[] {
  if (result.ending === 'early') return [];
  if (result.ending === 'won' && !earlier.some((r) => r.ending === 'won')) {
    const anyWin = `Your first win at ${manifest.name}`;
    return [earlier.length > 0 ? anyWin : `${anyWin}, first time out`];
  }
  const lines: string[] = [];
  for (const measure of measuresInOrder(manifest)) {
    const value = measured(measure, result);
    const best = bestOf(measure, earlier);
    if (value === null || best === null || !beats(measure, value, best)) continue;
    lines.push(`Your ${measure.label.charAt(0).toLowerCase()}${measure.label.slice(1)} yet`);
  }
  return lines.slice(0, 2);
}
