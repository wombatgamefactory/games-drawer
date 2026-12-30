// How a die looks, drawn by us: flat, large pips, in white and four colours. Each colour has its own small
// mark as well, so that no die or row is told apart by colour alone. Plain markup: it needs no stylesheet.
export type DieColour = 'white' | 'red' | 'yellow' | 'green' | 'blue';

export const COLOUR_NAMES: Record<DieColour, string> = { white: 'White', red: 'Red', yellow: 'Yellow', green: 'Green', blue: 'Blue' };

/** A mark for each colour, in a box from -10 to 10. White has none. */
const MARK_PATHS: Record<Exclude<DieColour, 'white'>, string> = {
  red: 'M0-9.5 10 8H-10Z', // triangle
  yellow: 'M0-10.5 3.1-3.4 10.6-2.9 4.8 2.1 6.6 9.6 0 5.5-6.6 9.6-4.8 2.1-10.6-2.9-3.1-3.4Z', // star
  green: 'M-8.5-8.5H8.5V8.5H-8.5Z', // square
  blue: 'M0-11 9 0 0 11-9 0Z', // diamond
};

/** The colour's mark on its own, filled with the current text colour. Empty for white. */
export function markSvg(colour: DieColour): string {
  return colour === 'white' ? '' : `<svg class="die-mark" viewBox="-11 -11 22 22" aria-hidden="true"><path d="${MARK_PATHS[colour]}"/></svg>`;
}

const AT = { a: 28, b: 50, c: 72 } as const;
const PIPS: Record<number, [number, number][]> = {
  1: [[AT.b, AT.b]],
  2: [[AT.a, AT.a], [AT.c, AT.c]],
  3: [[AT.a, AT.a], [AT.b, AT.b], [AT.c, AT.c]],
  4: [[AT.a, AT.a], [AT.c, AT.a], [AT.a, AT.c], [AT.c, AT.c]],
  5: [[AT.a, AT.a], [AT.c, AT.a], [AT.b, AT.b], [AT.a, AT.c], [AT.c, AT.c]],
  6: [[AT.a, AT.a], [AT.c, AT.a], [AT.a, AT.b], [AT.c, AT.b], [AT.a, AT.c], [AT.c, AT.c]],
};

const BODY: Record<DieColour, string> = { white: 'var(--cream-0)', red: '#b3221e', yellow: '#f6d05c', green: '#1f6b42', blue: '#1f5a9e' };
const dark = (colour: DieColour): boolean => colour === 'red' || colour === 'green' || colour === 'blue';

/** A die face. A value of 0 is a blank die, not yet thrown. */
export function dieSvg(value: number, colour: DieColour = 'white'): string {
  const ink = dark(colour) ? 'var(--cream-0)' : 'var(--ink)';
  // A coloured die needs a pale edge to stand out from the green table.
  const edge = dark(colour) ? 'stroke:var(--cream-0);stroke-width:3' : 'stroke:rgb(18 48 31 / 0.35);stroke-width:2';
  const mark = colour === 'white' ? '' : `<path d="${MARK_PATHS[colour]}" style="fill:${ink}" transform="translate(87 13) scale(.78)"/>`;
  const pips = (PIPS[value] ?? []).map(([x, y]) => `<circle class="die-pip" cx="${x}" cy="${y}" r="9.5" style="fill:${ink}"/>`).join('');
  return `<svg class="die-face die-${colour}" viewBox="0 0 100 100" aria-hidden="true"><rect x="1.5" y="1.5" width="97" height="97" rx="19" style="fill:${BODY[colour]};${edge}"/>${pips}${mark}</svg>`;
}
