import type { GameManifest } from '../../contracts/game';
import { fanArt, miniCard } from '../../ui/tile-art';

/** A card-sized empty place for the How to play picture. */
const place = (x: number, dashed: boolean, inside = ''): string =>
  `<g transform="translate(${x} 58)"><rect x="-22" y="-31" width="44" height="62" rx="6" fill="${dashed ? '#12301f' : '#e3ecdf'}" stroke="${dashed ? '#d3e2d6' : '#fdf8ec'}" stroke-width="1.6"${dashed ? ' stroke-dasharray="5 4"' : ''}/>${inside}</g>`;
const word = (x: number, y: number, text: string): string =>
  `<text x="${x}" y="${y}" text-anchor="middle" font-size="13" font-weight="700" fill="#fdf8ec">${text}</text>`;
const mark = (suit: string): string => `<text y="9" text-anchor="middle" font-size="26" fill="#2f6a53">${suit}</text>`;

const tableFigure = `<svg viewBox="0 0 460 100" aria-hidden="true">${word(100, 17, 'Free cells')}${word(358, 17, 'Home piles')}${[28, 76, 124, 172]
  .map((x, i) => (i === 0 ? miniCard('9C', x, 58) : place(x, true)))
  .join('')}${miniCard('AS', 286, 58)}${['♥', '♦', '♣'].map((s, i) => place(334 + i * 48, false, mark(s))).join('')}</svg>`;

export const manifest: GameManifest = {
  id: 'freecell',
  name: 'FreeCell',
  tagline: 'Every card on show',
  status: 'ready',
  kind: 'solitaire',
  tileArt: fanArt(['AC', '2D', '3S']),
  options: [],
  settingKey: () => 'standard',
  settingLabel: () => 'FreeCell',
  // F14
  measures: [
    { key: 'moves', label: 'Fewest moves', better: 'lower', format: 'count', winsOnly: true, personalBest: true },
    { key: 'seconds', label: 'Fastest win', better: 'lower', format: 'duration', winsOnly: true },
  ],
  winnableDeals: true,
  howToPlay: {
    sections: [
      {
        heading: 'Goal',
        body: ['Move all 52 cards onto the four home piles, one for each suit, from Ace up to King.'],
      },
      {
        heading: 'The table',
        body: [
          'Every card starts face up in eight columns, so nothing is hidden. There are also four empty spaces called free cells, and the four home piles.',
          { figure: tableFigure, alt: 'Four free cells, one holding a card, and four home piles, one holding the Ace of Spades.' },
          'With the iPad on its side, the free cells are down the left and the home piles down the right. Held upright, both are across the top.',
        ],
      },
      {
        heading: 'Your turn',
        body: [
          'Move the end card of a column, or a card from a free cell:',
          {
            list: [
              'onto a card one higher and of the other colour, such as a black five on a red six;',
              'into an empty column, where any card may go;',
              'into an empty free cell, which holds just one card;',
              'onto its home pile, when it is the next one needed.',
            ],
          },
          'You may also move a neat run of cards (going down, colours alternating) in one go. How many depends on how much empty space you have, because it is a short cut for moving them one at a time through the gaps. More empty cells and columns mean longer runs. Cards you are sure not to need again go home by themselves, unless you switch that off in Settings.',
          'Tap a card to move it to the best place, or drag it where you want it.',
        ],
      },
      { heading: 'Tip', body: ['Free cells are precious. Try to keep some empty, and aim to clear a whole column early.'] },
      {
        heading: 'Winning and scoring',
        body: [
          'You win when every card is home. There are no points: the game remembers your wins, fewest moves and fastest time. Think ahead, and use Undo or Hint as often as you like.',
        ],
      },
    ],
  },
};
