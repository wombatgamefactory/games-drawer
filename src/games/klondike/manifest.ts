import type { GameManifest } from '../../contracts/game';
import { fanArt } from '../../ui/tile-art';

export const manifest: GameManifest = {
  id: 'klondike',
  name: 'Klondike',
  tagline: 'The classic solitaire',
  status: 'ready',
  kind: 'solitaire',
  tileArt: fanArt(['KS', 'QH', 'JC']),
  options: [
    {
      key: 'draw',
      label: 'Turning over the stock',
      choices: [
        { value: '1', label: 'Draw 1', detail: 'One card at a time' },
        { value: '3', label: 'Draw 3', detail: 'Three at a time, harder' },
      ],
      default: '1', // K11
      applies: 'new-game',
    },
  ],
  settingKey: (options) => (options.draw === '3' ? 'draw-3' : 'draw-1'),
  settingLabel: (key) => (key === 'draw-3' ? 'Draw 3' : 'Draw 1'),
  // K16
  measures: [
    { key: 'moves', label: 'Fewest moves', better: 'lower', format: 'count', winsOnly: true, personalBest: true },
    { key: 'seconds', label: 'Fastest win', better: 'lower', format: 'duration', winsOnly: true },
  ],
  winnableDeals: true,
  howToPlay: {
    sections: [
      {
        heading: 'Goal',
        body: ['Move all 52 cards onto the four piles at the top, one pile for each suit, each running from Ace up to King.'],
      },
      {
        heading: 'The table',
        body: [
          'Below are seven columns. Only the end card of each column starts face up. The spare cards sit in a pile called the stock.',
          'With the iPad on its side, the stock is on the left and the four piles are down the right.',
        ],
      },
      {
        heading: 'Your turn',
        body: [
          'Make any one of these moves, as often as you like:',
          {
            list: [
              'Place a card on one that is one higher and the other colour, such as a red seven on a black eight.',
              'Move a whole run of face-up cards together in the same way.',
              'Put a King, with any cards on it, into an empty column. Nothing else may go there.',
              'Move an Ace to the top, then the Two of the same suit, and so on.',
              'Tap the stock to turn over one card (or three, if you choose Draw 3). You may play the top turned card. When the stock runs out, tap again to go round again, as often as you wish.',
            ],
          },
          'A face-down card turns over by itself once it is uncovered. You may bring a card back down from the top piles if it helps. Cards you are sure not to need again go up by themselves, unless you switch that off in Settings.',
        ],
      },
      {
        heading: 'Winning and scoring',
        body: [
          'You win when every card is on the top piles. There are no points: the game remembers your wins, fewest moves and fastest time. Undo and Hint are always there, and using them costs nothing.',
        ],
      },
    ],
  },
};
