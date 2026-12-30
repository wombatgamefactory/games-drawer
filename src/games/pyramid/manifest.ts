import type { GameManifest } from '../../contracts/game';
import { miniCard, tileSvg } from '../../ui/tile-art';

const label = (x: number, y: number, text: string): string =>
  `<text x="${x}" y="${y}" text-anchor="middle" font-size="14" font-weight="700" fill="#fdf8ec">${text}</text>`;

/** A nine and a four lying on a covered card. */
const freeFigure = `<svg viewBox="0 0 460 140" aria-hidden="true">${miniCard('QS', 140, 38)}<rect x="118" y="7" width="44" height="62" rx="6" fill="#3c5046" opacity=".45"/>${miniCard('9H', 113, 72)}${miniCard('4C', 167, 72)}${label(140, 126, '9 + 4 = 13')}${miniCard('KD', 330, 55)}${label(330, 126, 'A King is 13 by itself')}</svg>`;

export const manifest: GameManifest = {
  id: 'pyramid',
  name: 'Pyramid',
  tagline: 'Pairs that make thirteen',
  status: 'ready',
  kind: 'solitaire',
  tileArt: tileSvg(miniCard('KD', 80, 36, 0, 1.05) + miniCard('9C', 53, 78, 0, 1.05) + miniCard('4H', 107, 78, 0, 1.05)),
  options: [
    {
      key: 'redeals',
      label: 'Extra trips through the spare cards',
      choices: [
        { value: '0', label: 'None', detail: 'Once through, harder' },
        { value: '2', label: 'Two', detail: 'Three times through' },
        { value: 'unlimited', label: 'No limit', detail: 'As often as you like' },
      ],
      default: '2', // P10
      applies: 'new-game',
    },
  ],
  settingKey: (options) => `redeals-${options.redeals === '0' || options.redeals === 'unlimited' ? options.redeals : '2'}`,
  settingLabel: (key) => (key === 'redeals-0' ? 'No redeals' : key === 'redeals-unlimited' ? 'Unlimited redeals' : 'Two redeals'),
  // P13
  measures: [
    { key: 'cardsLeft', label: 'Fewest cards left', better: 'lower', format: 'count', winsOnly: false },
    { key: 'moves', label: 'Fewest moves', better: 'lower', format: 'count', winsOnly: true, personalBest: true },
    { key: 'seconds', label: 'Fastest win', better: 'lower', format: 'duration', winsOnly: true },
  ],
  winnableDeals: true,
  howToPlay: {
    sections: [
      { heading: 'Goal', body: ['Clear the pyramid by taking away cards that add up to thirteen.'] },
      { heading: 'Card values', body: ['Ace is 1, number cards are their number, Jack is 11, Queen is 12 and King is 13.'] },
      {
        heading: 'The table',
        body: [
          'Twenty-eight cards form a pyramid of seven rows. You can use a pyramid card only when no other card is lying on top of it. Those still covered are shaded.',
          { figure: freeFigure, alt: 'A nine and a four, both free, lying on a shaded Queen. Nine and four make thirteen. A King is thirteen by itself.' },
          'The spare cards are in a face-up pile called the stock, with a second pile beside it for cards you pass over.',
        ],
      },
      {
        heading: 'Your turn',
        body: [
          'Either:',
          {
            list: [
              'tap two free cards that add up to thirteen, such as a nine and a four, or a Queen and an Ace; or',
              'tap a King to remove it by itself; or',
              'press Turn a card to move the top stock card onto the second pile and see the next one.',
            ],
          },
          'The top cards of both piles are free, so they can pair with each other or with the pyramid.',
          'When the stock runs out, turn the second pile over and go again. You normally get two of these extra trips.',
          'After your move, a free King in the pyramid is taken away for you, unless you switch that off in Settings.',
        ],
      },
      {
        heading: 'Winning and scoring',
        body: [
          'You win by clearing every card in the pyramid; spare cards do not matter. Otherwise your result is the number of pyramid cards left, and fewer is better. Undo and Hint are free whenever you like.',
        ],
      },
    ],
  },
};
