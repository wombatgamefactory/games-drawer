// The compact "game code" in a report, shared with the tool in tools/report, so it uses nothing but
// what both a browser and Node have.
//
//   GD1.<z|j>.<length>.<data>
//
// `data` is base64url (it needs no escaping in a mailto link) of the UTF-8 JSON of a ReportPayload,
// deflated for `z` and as it is for `j`. `length` is the length of `data`, so a cut-off code is noticed.
// Mail programs may wrap the lines or quote them with ">"; both are ignored.

export interface ReportGame {
  id: string;
  /** Engine version. */
  ev: number;
  seed: number;
  options: Record<string, string>;
  /** Moves joined by spaces (a list if any move holds a space). */
  moves: string | string[];
  /** A fingerprint of the position, to prove that it was rebuilt. */
  hash: string;
  /** Only when the moves don't lead to the position (an update changed a rule under a saved game). */
  state?: unknown;
  drift?: true;
}

export interface ReportPayload {
  v: 1;
  /** Milliseconds since 1970, and minutes to add for local time. */
  at: number;
  off: number;
  app: string;
  build: string;
  screen: string;
  game?: ReportGame;
  settings?: Record<string, unknown>;
  device?: Record<string, string | number | boolean>;
  /** [seconds before the report, where, message] */
  errors?: [number, string, string][];
  /** [seconds before the report, what happened] */
  events?: [number, string][];
  /** Parts of the snapshot that could not be taken. */
  failed?: string[];
}

export const movesOf = (game: ReportGame): string[] =>
  Array.isArray(game.moves) ? game.moves : game.moves === '' ? [] : game.moves.split(' ');

export const packMoves = (moves: readonly string[]): string | string[] => (moves.some((m) => m.includes(' ') || m === '') ? [...moves] : moves.join(' '));

/** FNV-1a of the JSON of a position. */
export function hashState(state: unknown): string {
  const text = JSON.stringify(state);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

type Stream = { readable: ReadableStream<Uint8Array>; writable: WritableStream<BufferSource> };

async function through(bytes: Uint8Array, stream: Stream): Promise<Uint8Array> {
  const writer = stream.writable.getWriter();
  // Errors surface on the reading side.
  writer.write(bytes as BufferSource).catch(() => undefined);
  writer.close().catch(() => undefined);
  return new Uint8Array(await new Response(stream.readable).arrayBuffer());
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

export async function encodeReport(payload: ReportPayload): Promise<string> {
  const plain = new TextEncoder().encode(JSON.stringify(payload));
  let kind = 'j';
  let bytes: Uint8Array = plain;
  try {
    bytes = await through(plain, new CompressionStream('deflate-raw') as Stream);
    kind = 'z';
  } catch {
    // An old browser: longer, but still readable.
  }
  const data = toBase64Url(bytes);
  return `GD1.${kind}.${data.length}.${data}`;
}

export const CODE_START = '--- game code ---';
export const CODE_END = '--- end of code ---';

/** Finds the code in the text of an email or report file. Throws with words saying what is wrong. */
export async function decodeReport(text: string): Promise<ReportPayload> {
  const start = text.indexOf(CODE_START);
  let block = start >= 0 ? text.slice(start + CODE_START.length) : text;
  const end = block.indexOf(CODE_END);
  if (end >= 0) block = block.slice(0, end);
  const squashed = block.replace(/^\s*>+/gm, '').replace(/\s+/g, '');
  const found = /GD1\.([zj])\.(\d+)\.([A-Za-z0-9_-]+)/.exec(squashed);
  if (!found) throw new Error('There is no game code in that text.');
  const [, kind, length, rest] = found as unknown as [string, string, string, string];
  if (rest.length < Number(length)) throw new Error(`The game code is cut off: ${rest.length} of ${length} characters arrived.`);
  let bytes = fromBase64Url(rest.slice(0, Number(length)));
  if (kind === 'z') bytes = await through(bytes, new DecompressionStream('deflate-raw') as Stream);
  const payload = JSON.parse(new TextDecoder().decode(bytes)) as ReportPayload;
  if (payload.v !== 1) throw new Error('That code was made by a newer version of the app.');
  return payload;
}
