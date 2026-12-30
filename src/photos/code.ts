// The family code: what it looks like, how typing is forgiven and how a slip is noticed. Shared with the
// tool in tools/photos, which Node runs straight from this file, so it must import nothing.
//
// Twenty letters in five groups of four. Eighteen are random; the last two are check letters, so that a
// slip is caught at once and not after a slow attempt to open the photos. The check letters are worked
// out from the other eighteen and add no secrecy.

/** 23 letters: no I, Q or U, which are easily taken for L, O and V. 23 is prime, as the check needs. */
export const ALPHABET = 'ABCDEFGHJKLMNOPRSTVWXYZ';
export const LENGTH = 20;
export const RANDOM_LETTERS = 18;
const GROUP = 4;

/** Things typed by mistake for a letter. The code itself holds no digits, so none is ambiguous. */
const LOOKALIKES: Record<string, string> = {
  I: 'L',
  '|': 'L',
  '1': 'L',
  Q: 'O',
  '0': 'O',
  U: 'V',
  '2': 'Z',
  '5': 'S',
  '6': 'G',
  '8': 'B',
};

/** Capitals only, with spaces, hyphens and punctuation gone and look-alikes put right. */
export function normaliseCode(input: string): string {
  return [...input.normalize('NFKC').toUpperCase().replace(/[^\p{L}\p{N}|]/gu, '')].map((c) => LOOKALIKES[c] ?? c).join('');
}

/** "ABCD-EFGH-..." */
export function formatCode(code: string): string {
  return (code.match(new RegExp(`.{1,${GROUP}}`, 'g')) ?? []).join('-');
}

export type CodeCheck =
  | { ok: true; code: string }
  | { ok: false; problem: 'empty' | 'letters' | 'swap' }
  | { ok: false; problem: 'short' | 'long'; count: number }
  /** `group` is 1 to 5, or null when it can't be told. Right whenever only one letter is wrong. */
  | { ok: false; problem: 'slip'; group: number | null };

const mod = (n: number): number => ((n % 23) + 23) % 23;

/** The two weighted sums that are zero for a code as issued. */
function sums(values: number[]): [number, number] {
  return [mod(values.reduce((sum, v) => sum + v, 0)), mod(values.reduce((sum, v, i) => sum + v * (i + 1), 0))];
}

export function checkCode(input: string): CodeCheck {
  const code = normaliseCode(input);
  if (code === '') return { ok: false, problem: 'empty' };
  const values = [...code].map((c) => ALPHABET.indexOf(c));
  if (values.includes(-1)) return { ok: false, problem: 'letters' };
  if (values.length !== LENGTH) return { ok: false, problem: values.length < LENGTH ? 'short' : 'long', count: values.length };
  const [first, second] = sums(values);
  if (first === 0 && second === 0) return { ok: true, code };
  if (first === 0) return { ok: false, problem: 'swap' };
  // One wrong letter at position p, out by d, gives sums d and p·d.
  let position = 0;
  while (position < 23 && mod(position * first) !== second) position++;
  return { ok: false, problem: 'slip', group: position >= 1 && position <= LENGTH ? Math.ceil(position / GROUP) : null };
}

/** A new code. `randomBelow(n)` must be a uniform, cryptographically strong whole number from 0 to n - 1. */
export function makeCode(randomBelow: (n: number) => number): string {
  const values = Array.from({ length: RANDOM_LETTERS }, () => randomBelow(ALPHABET.length));
  const [a, b] = sums(values);
  const last = mod((RANDOM_LETTERS + 1) * a - b);
  values.push(mod(-a - last), last);
  return values.map((v) => ALPHABET[v]).join('');
}

/**
 * The code in the part of an address after "#", or null if that isn't one. `code=...` is always taken for
 * one, so that even a damaged code is removed from the address; otherwise it must be about the right
 * length, so that the app's own addresses are left alone.
 */
export function codeInAddress(fragment: string): string | null {
  let text = fragment;
  try {
    text = decodeURIComponent(fragment);
  } catch {
    // Keep it as it came.
  }
  const named = /^\s*(?:code|family|photos)\s*=(.*)$/is.exec(text);
  if (named) return named[1]!;
  if (!/^[A-Za-z0-9\s\-_.|]+$/.test(text)) return null;
  const length = normaliseCode(text).length;
  return length >= LENGTH - 4 && length <= LENGTH + 4 ? text : null;
}
