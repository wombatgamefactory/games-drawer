import type { GameManifest } from '../../contracts/game';
import { tileSvg } from '../../ui/tile-art';

const figure = (digit: string, x: number, y: number, ink: string): string =>
  `<text x="${x}" y="${y}" text-anchor="middle" class="card-rank" style="font-size:21px;fill:${ink}">${digit}</text>`;

const art = tileSvg(
  `<rect x="35.5" y="17" width="92" height="92" rx="9" fill="#17382c" opacity=".16"/>
  <rect x="34" y="14" width="92" height="92" rx="9" fill="#fffdf7" stroke="#24533f" stroke-width="3"/>
  <rect x="65" y="45" width="30" height="30" fill="#f2c14e"/>
  <path d="M44.5 15v90M54.8 15v90M75.2 15v90M85.5 15v90M105.8 15v90M116 15v90M35 24.5h90M35 34.8h90M35 55.2h90M35 65.5h90M35 85.8h90M35 96h90" stroke="#e3ecdf" stroke-width="1"/>
  <path d="M65 15v90M95 15v90M35 45h90M35 75h90" stroke="#24533f" stroke-width="2.5"/>
  ${figure('5', 50, 37, '#22302a')}${figure('3', 110, 37, '#22302a')}${figure('9', 80, 67, '#12301f')}${figure('1', 50, 97, '#22302a')}${figure('8', 110, 97, '#22302a')}${figure('7', 80, 37, '#2f6a53')}${figure('2', 50, 67, '#2f6a53')}`,
);

const LEVELS = [
  { value: 'gentle', label: 'Gentle', detail: 'A relaxed start' },
  { value: 'easy', label: 'Easy', detail: 'More to fill in' },
  { value: 'medium', label: 'Medium', detail: 'Takes some thought' },
  { value: 'hard', label: 'Hard', detail: 'A real workout' },
];

export const manifest: GameManifest = {
  id: 'sudoku',
  name: 'Sudoku',
  tagline: 'One of each, 1 to 9',
  status: 'ready',
  kind: 'puzzle',
  tileArt: art,
  options: [
    { key: 'level', label: 'How hard', choices: LEVELS, default: 'gentle', applies: 'new-game' },
    {
      key: 'check',
      label: 'Mistake checking',
      choices: [
        { value: 'on', label: 'On', detail: 'A wrong number is marked at once' },
        { value: 'off', label: 'Off', detail: 'Only two of a kind are marked' },
      ],
      default: 'on',
      applies: 'any-time',
    },
  ],
  settingKey: (options) => LEVELS.find((level) => level.value === options.level)?.value ?? 'gentle',
  settingLabel: (key) => LEVELS.find((level) => level.value === key)?.label ?? 'Gentle',
  measures: [{ key: 'seconds', label: 'Shortest time', better: 'lower', format: 'duration', winsOnly: true, personalBest: true }],
  winnableDeals: false,
  // Moves here are numbers and notes entered and taken back: not a thing worth counting out.
  soFar: () => '',
  recentWords: () => '',
  howToPlay: {
    sections: [
      {
        heading: 'Goal',
        body: ['Fill every empty square so that each row, each column and each bold box holds the numbers 1 to 9, once each.'],
      },
      {
        heading: 'The board',
        body: [
          'Nine boxes of nine squares. The heavy numbers on shaded squares were there from the start and stay put. Every puzzle has one answer, and you can always reason your way to it without guessing.',
        ],
      },
      {
        heading: 'Your turn',
        body: [
          'Put in numbers in whichever way you like:',
          { list: ['Tap a square, then a number.', 'Or tap a number first, then each square it goes in. Tap the number again to stop.'] },
          'Undo takes back as much as you like, and Erase clears a square. A wrong number is marked at once; you can turn that off in the Menu. There is no limit on mistakes.',
        ],
      },
      {
        heading: 'Notes',
        body: [
          'Turn Notes on to pencil small numbers in a square while you decide. They tidy themselves as you place numbers. Fill notes writes every possibility in for you.',
        ],
      },
      {
        heading: 'Hints',
        body: ['Hint explains the next step and lights the squares it means. Press it again and it does that step for you.'],
      },
    ],
  },
};
