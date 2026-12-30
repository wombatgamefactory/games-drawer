import type { GameManifest } from '../../contracts/game';
import { dieSvg, markSvg } from '../../dice/face';
import { tileSvg } from '../../ui/tile-art';
import type { Colour } from './engine/sheet';

const BAND: Record<Colour, string> = { red: '#b3221e', yellow: '#f6d05c', green: '#1f6b42', blue: '#1f5a9e' };

const cross = (x: number, y: number, r: number): string =>
  `<path d="M${x - r} ${y - r}l${2 * r} ${2 * r}M${x + r} ${y - r}l${-2 * r} ${2 * r}" style="fill:none;stroke:#22302a;stroke-width:3.5;stroke-linecap:round"/>`;

/** Four coloured bands of squares, some crossed, each with its mark. */
const art = tileSvg(
  (['red', 'yellow', 'green', 'blue'] as const)
    .map((colour, row) => {
      const y = 6 + row * 28;
      const squares = [0, 1, 2, 3, 4, 5]
        .map((i) => `<rect x="${42 + i * 18}" y="${y + 4}" width="15" height="16" rx="3" style="fill:#fffdf7"/>`)
        .join('');
      const crosses = [[0, 1], [0, 2, 3], [1], [0, 3, 4]][row]!.map((i) => cross(49.5 + i * 18, y + 12, 4.5)).join('');
      const mark = markSvg(colour).replace('<svg ', `<svg x="20" y="${y + 4}" width="16" height="16" style="fill:${colour === 'yellow' ? '#22302a' : '#fffdf7'}" `);
      return `<rect x="12" y="${y}" width="140" height="24" rx="6" style="fill:${BAND[colour]}"/>${mark}${squares}${crosses}`;
    })
    .join(''),
);

/** The start of a red row with two crosses. */
const rowFigure = (): string => {
  const cells = [2, 3, 4, 5, 6, 7, 8]
    .map((n, i) => {
      const x = 36 + i * 38;
      const label = `<text x="${x + 16}" y="31" text-anchor="middle" style="fill:var(--ink);font-size:18px;font-weight:700">${n}</text>`;
      return `<rect x="${x}" y="8" width="32" height="34" rx="6" style="fill:var(--cream-0)"/>${label}${n === 3 || n === 6 ? cross(x + 16, 25, 10) : ''}`;
    })
    .join('');
  const mark = markSvg('red').replace('<svg ', '<svg x="9" y="15" width="20" height="20" style="fill:#fffdf7" ');
  return `<svg viewBox="0 0 306 50" width="100%" style="max-width:420px" aria-hidden="true"><rect width="306" height="50" rx="9" style="fill:${BAND.red}"/>${mark}${cells}</svg>`;
};

/** Two white dice and a coloured one. */
const diceFigure = (): string => {
  const place = (svg: string, x: number) => svg.replace('<svg ', `<svg x="${x}" y="4" width="48" height="48" `);
  return `<svg viewBox="0 0 196 56" width="100%" style="max-width:250px" aria-hidden="true">${place(dieSvg(4), 4)}${place(dieSvg(2), 60)}${place(dieSvg(5, 'blue'), 140)}</svg>`;
};

const LEVELS: Record<string, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };

export const manifest: GameManifest = {
  id: 'fourrows',
  name: 'Four Rows',
  tagline: 'Cross off, left to right',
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
        { value: 'hard', label: 'Hard', detail: 'It weighs every number' },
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
    const { throwNo } = state as { throwNo?: number };
    return throwNo ? `Throw ${throwNo}` : '';
  },
  howToPlay: {
    sections: [
      {
        heading: 'Goal',
        body: ['Cross off as many numbers as you can in your four rows. The more you have in one row, the more each is worth.'],
      },
      {
        heading: 'The rows',
        body: [
          'Red and yellow count up from 2 to 12. Green and blue count down from 12 to 2. You must work from left to right. You may skip numbers, but you can’t go back for them.',
          { figure: rowFigure(), alt: 'The start of the red row with 3 and 6 crossed off. 2, 4 and 5 have been passed.' },
        ],
      },
      {
        heading: 'Each throw',
        body: [
          'Each throw has two steps.',
          {
            list: [
              'White dice, for you both. Add the two white dice. You may each cross off that number in any one row, or leave it.',
              'A coloured die, for whoever threw. Add one white die to one coloured die, and you may cross off that number in the same colour’s row.',
            ],
          },
          { figure: diceFigure(), alt: 'White dice showing 4 and 2, and a blue die showing 5.' },
          'Here the white dice make 6 for you both. Whoever threw may then cross off blue 9 or blue 7.',
          'You take turns to throw. If it’s your throw and you cross off nothing at all, that’s a miss, and costs 5 points.',
        ],
      },
      {
        heading: 'Closing a row',
        body: ['With at least five crosses in a row you can take its last number. You get the lock as an extra cross, the row is closed to both of you, and its die goes away.'],
      },
      {
        heading: 'The end',
        body: ['The game stops when two rows are closed, or when someone has four misses.'],
      },
      {
        heading: 'Scoring',
        body: ['One cross is worth 1 point, two are worth 3, three are worth 6, and so on, up to 78 for a full row. The higher total wins.'],
      },
    ],
  },
};
