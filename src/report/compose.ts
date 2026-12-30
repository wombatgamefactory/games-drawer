// Writing the email, and fitting it into a link.
//
// THE LIMIT. A report is sent as a `mailto:` link, and nothing sets or documents a longest length: Apple
// publishes none for Mail on an iPad, and RFC 6068 gives none. What is documented is far shorter than what
// Apple's own software manages: Windows and older browsers cut addresses at about 2,083 characters
// (Microsoft, "URL Length Limits", learn.microsoft.com/en-us/archive/blogs/ieinternals/url-length-limits),
// Outlook 2013 trimmed mail links to 2,070 (vialect.net/blog/mailto-limits), and the usual advice is to stay
// under 2,000. So the WHOLE link, with every character escaped as it will be sent, is kept to 2,000, which
// is safe whichever mail program the iPad hands it to.
//
// To fit, the oldest details go first. The game, options, seed and moves are never cut: if they won't fit
// by themselves, the email says so and asks for the file.
import type { GameManifest } from '../contracts/game';
import { CODE_END, CODE_START, encodeReport, movesOf } from './code';
import type { ReportPayload } from './code';

export const LINK_LIMIT = 2000;
export const ADDRESS = 'info@wombatgamefactory.com';
/** The most the player can type. */
export const TYPED_LIMIT = 1000;

export interface Email {
  to: string;
  subject: string;
  body: string;
}

/** Exactly as the web platform makes it. */
export const mailLink = ({ to, subject, body }: Email): string => `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

const two = (n: number): string => String(n).padStart(2, '0');

export function whenText(at: number, off: number): string {
  const d = new Date(at + off * 60000);
  return `${two(d.getUTCDate())}/${two(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`;
}

export function gameLine(payload: ReportPayload, games: readonly GameManifest[]): string {
  const { game } = payload;
  if (!game) return `No game open (on the ${payload.screen} screen)`;
  const manifest = games.find((g) => g.id === game.id);
  let setting = '';
  try {
    setting = manifest ? manifest.settingLabel(manifest.settingKey(game.options)) : '';
  } catch {
    // The name alone will do.
  }
  const name = manifest?.name ?? game.id;
  const moves = movesOf(game).length;
  return `${name}${setting && setting !== name ? ` (${setting})` : ''}, deal ${game.seed}, ${moves} ${moves === 1 ? 'move' : 'moves'}`;
}

const DEVICES: Record<string, string> = { ipad: 'iPad', iphone: 'iPhone', other: 'Computer' };

/** The part of the email a person reads. It costs little, so the device line stays when the code loses it. */
export function summary(payload: ReportPayload, games: readonly GameManifest[], detail: 'full' | 'short' = 'full'): string[] {
  const device = payload.device ?? {};
  const lines = [gameLine(payload, games), `Version ${payload.app} (${payload.build}), ${whenText(payload.at, payload.off)}`];
  if (payload.device) lines.push(`${DEVICES[String(device.device)] ?? 'Unknown device'}${device.installed === true ? ', Home Screen' : ''}, ${String(device.width)}x${String(device.height)}`);
  const last = payload.errors?.at(-1);
  if (last && detail === 'full') lines.push(`Last error: ${last[2].slice(0, 110)}`);
  if (payload.game?.drift) lines.push('Note: the moves no longer rebuild this position.');
  return lines;
}

const NEWLINE = '\r\n';

function emailOf(payload: ReportPayload, games: readonly GameManifest[], message: string, code: string | null, detail: 'full' | 'short'): Email {
  const name = games.find((g) => g.id === payload.game?.id)?.name;
  const lines = [
    message ? `What happened: ${message}` : 'What happened: ',
    '',
    ...summary(payload, games, detail),
    '',
    ...(code === null
      ? ['This game is too long to fit in an email. Please send the file as well: go back to the app and tap "Send as a file".']
      : ['The code below lets us see just what you saw. Please leave it as it is.', '', CODE_START, code, CODE_END]),
  ];
  return { to: ADDRESS, subject: `Games Drawer problem${name ? `: ${name}` : ''}`, body: lines.join(NEWLINE) };
}

/** The oldest of a list are at its start. */
const newest = <T>(list: T[] | undefined, count: number): T[] | undefined => (count === 0 ? undefined : list?.slice(-count));

const shortDevice = (device: ReportPayload['device']): ReportPayload['device'] => {
  if (!device) return undefined;
  const { browser: _browser, ...rest } = device;
  // "Version/18.1" and the system version say what is needed of the long browser name.
  const system = /OS (\d+[_.]\d+)|Version\/(\d+\.\d+)/g;
  const found = [...String(device.browser ?? '').matchAll(system)].map((m) => m[0]).join(' ');
  return found ? { ...rest, browser: found } : rest;
};

/** Less and less detail. The last has only what rebuilds the position. */
export function levels(payload: ReportPayload): ReportPayload[] {
  const { settings, device, errors, events, game, ...core } = payload;
  const bare = game && (({ state: _state, ...rest }) => rest)(game);
  const make = (keep: Partial<ReportPayload>, gameOf = game): ReportPayload =>
    JSON.parse(JSON.stringify({ ...core, game: gameOf, ...keep })) as ReportPayload;
  return [
    make({ settings, device, errors, events }),
    make({ settings, device, errors: newest(errors, 5), events: newest(events, 10) }),
    make({ settings, device: shortDevice(device), errors: newest(errors, 3), events: newest(events, 3) }),
    make({ settings, device: shortDevice(device), errors: newest(errors, 2) }),
    make({ device: shortDevice(device), errors: newest(errors, 1) }, bare),
    make({}, bare),
  ];
}

export interface Prepared {
  /** Most detail first, with the code of each. */
  codes: { payload: ReportPayload; code: string }[];
}

/** Done as the report opens, so that the tap that sends needn't wait for anything. */
export async function prepare(payload: ReportPayload): Promise<Prepared> {
  const codes: Prepared['codes'] = [];
  for (const level of levels(payload)) codes.push({ payload: level, code: await encodeReport(level) });
  return { codes };
}

export interface Fitted {
  email: Email;
  /** False if the game would not fit and the file is needed. */
  whole: boolean;
  /** Which level of detail went into the code; 0 is all of it. */
  level: number;
  length: number;
}

const cut = (message: string, length: number): string =>
  message.length <= length ? message : `${Array.from(message).slice(0, length).join('')}... (cut short)`;

export function fit(prepared: Prepared, games: readonly GameManifest[], typed: string, limit = LINK_LIMIT): Fitted {
  // Lone halves of a character would make the link impossible to build.
  const message = typed.trim().slice(0, TYPED_LIMIT).replace(/\p{Surrogate}/gu, '').replace(/\r?\n/g, NEWLINE);
  const { codes } = prepared;
  const full = codes[0]!.payload;
  const attempt = (level: number, words: string, code: string | null, detail: 'full' | 'short'): Fitted | null => {
    const email = emailOf(full, games, words, code, detail);
    const length = mailLink(email).length;
    return length <= limit ? { email, whole: code !== null, level, length } : null;
  };
  // In order: drop old details; then shorten what was typed; then drop the rest of the details.
  const last = codes.length - 1;
  const tries: [number, number, 'full' | 'short'][] = [
    ...codes.slice(0, last).map((_, level): [number, number, 'full' | 'short'] => [level, TYPED_LIMIT * 2, level < 3 ? 'full' : 'short']),
    [last - 2, 200, 'short'],
    [last - 1, 200, 'short'],
    [last, 200, 'short'],
    [last, 60, 'short'],
    [last, 0, 'short'],
  ];
  for (const [level, words, detail] of tries) {
    const fitted = attempt(level, cut(message, words), codes[level]!.code, detail);
    if (fitted) return fitted;
  }
  for (const words of [message.length, 300, 100, 0]) {
    const fitted = attempt(0, cut(message, words), null, 'short');
    if (fitted) return fitted;
  }
  // Not reachable with a sensible limit; still better than nothing.
  const email = { to: ADDRESS, subject: 'Games Drawer problem', body: 'Please send the file from "Send as a file".' };
  return { email, whole: false, level: last, length: mailLink(email).length };
}

/** The same report with nothing left out, for a file or the clipboard. */
export function fullText(prepared: Prepared, games: readonly GameManifest[], typed: string): string {
  const { payload, code } = prepared.codes[0]!;
  return [`The Games Drawer report for ${ADDRESS}`, '', `What happened: ${typed.trim().slice(0, TYPED_LIMIT)}`, '', ...summary(payload, games), '', CODE_START, code, CODE_END, ''].join('\n');
}

export function fileName(payload: ReportPayload): string {
  const d = new Date(payload.at + payload.off * 60000).toISOString();
  return `games-drawer-report-${d.slice(0, 10)}-${d.slice(11, 13)}${d.slice(14, 16)}.txt`;
}
