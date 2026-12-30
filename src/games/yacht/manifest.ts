import type { GameManifest } from '../../contracts/game';
import { dieSvg } from '../../dice/face';
import { tileSvg } from '../../ui/tile-art';

/** A die placed in a figure. */
const die = (value: number, x: number, y: number, size: number, turn = 0): string =>
  `<g transform="translate(${x} ${y}) rotate(${turn})">${dieSvg(value).replace('<svg ', `<svg x="${-size / 2}" y="${-size / 2}" width="${size}" height="${size}" `)}</g>`;

/** A die lying on the tile, with its shadow. */
const lying = (value: number, x: number, y: number, size: number, turn: number): string =>
  `<g transform="translate(${x + 2} ${y + 3}) rotate(${turn})"><rect x="${-size / 2}" y="${-size / 2}" width="${size}" height="${size}" rx="${size * 0.19}" fill="#17382c" opacity=".3"/></g>${die(value, x, y, size, turn)}`;

const art = tileSvg(lying(5, 36, 68, 52, -13) + lying(5, 80, 38, 52, 6) + lying(5, 124, 68, 52, 14) + lying(3, 80, 91, 42, -5));

/** Five dice in a row, the kept ones ringed. */
const row = (values: number[], kept: number[] = []): string =>
  `<svg viewBox="0 0 ${values.length * 56 + 6} 62" width="100%" style="max-width:${values.length * 70}px" aria-hidden="true">${values
    .map((value, i) => {
      const x = 31 + i * 56;
      const ring = kept.includes(i) ? `<rect x="${x - 27}" y="4" width="54" height="54" rx="12" style="fill:none;stroke:var(--gold);stroke-width:4"/>` : '';
      return die(value, x, 31, 46) + ring;
    })
    .join('')}</svg>`;

const LEVELS: Record<string, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };

export const manifest: GameManifest = {
  id: 'yacht',
  name: 'Yacht',
  tagline: 'Five dice, thirteen boxes',
  status: 'ready',
  kind: 'opponent',
  tileArt: art,
  options: [
    {
      key: 'level',
      label: 'How well the computer plays',
      choices: [
        { value: 'easy', label: 'Easy', detail: 'A relaxed game' },
        { value: 'medium', label: 'Medium', detail: 'A fair match' },
        { value: 'hard', label: 'Hard', detail: 'It works out the chances' },
      ],
      default: 'medium',
      applies: 'new-game',
    },
  ],
  settingKey: (options) => (options.level === 'easy' || options.level === 'hard' ? options.level : 'medium'),
  settingLabel: (key) => LEVELS[key] ?? 'Medium',
  // D5
  measures: [
    { key: 'score', label: 'Best winning score', better: 'higher', format: 'points', winsOnly: true, personalBest: true },
    { key: 'top', label: 'Highest score', better: 'higher', format: 'points', winsOnly: false },
  ],
  winnableDeals: false,
  soFar: ({ state }) => {
    const { cards, throwNo } = state as { cards?: { player?: (number | null)[] }; throwNo?: number };
    const filled = cards?.player?.filter((points) => points !== null).length ?? 0;
    return throwNo ? `Turn ${Math.min(13, filled + 1)}` : '';
  },
  howToPlay: {
    sections: [
      {
        heading: 'Goal',
        body: ['Fill your card with the best scores you can. After thirteen turns each, the higher total wins.'],
      },
      {
        heading: 'Your turn',
        body: [
          'Throw the five dice. Tap the ones you want to keep, then throw the rest again. You can do that twice, or stop sooner. You can change your mind about what you’ve kept.',
          { figure: row([6, 2, 6, 4, 1], [0, 2]), alt: 'Five dice with the two sixes kept, ready to throw the other three again.' },
        ],
      },
      {
        heading: 'Filling a box',
        body: ['Then choose one empty box on your card. The game shows what each would score. You must fill one every turn, even if it scores nothing, and it can’t be changed later.'],
      },
      {
        heading: 'The upper boxes',
        body: ['The upper boxes count just one number each: Fours adds up your fours. If the six of them reach 63, you get 35 extra. Three of each number gets you there.'],
      },
      {
        heading: 'The lower boxes',
        body: [
          'The lower boxes are for patterns: three or four the same, a full house (three of one and two of another), four or five in a row, and a Yacht, which is all five the same and scores 50. Chance takes anything.',
          { figure: row([3, 3, 5, 5, 5]), alt: 'Two threes and three fives: a full house, worth 25.' },
          'Three of one number and two of another: a full house, worth 25.',
        ],
      },
      {
        heading: 'Another Yacht',
        body: ['Another Yacht after you’ve scored one brings a bonus of 100, and still fills a box.'],
      },
      {
        heading: 'Tip',
        body: ['Tap Hint whenever you like. It’s free.'],
      },
    ],
  },
};
