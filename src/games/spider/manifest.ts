import type { GameManifest } from '../../contracts/game';
import { fanArt } from '../../ui/tile-art';

const LABELS: Record<string, string> = { 'suits-1': 'One suit', 'suits-2': 'Two suits', 'suits-4': 'Four suits' };

export const manifest: GameManifest = {
  id: 'spider',
  name: 'Spider',
  tagline: 'Ten columns, eight long runs',
  status: 'ready',
  kind: 'solitaire',
  tileArt: fanArt(['8S', '7S', '6S']),
  options: [
    {
      key: 'suits',
      label: 'Suits',
      choices: [
        { value: '1', label: 'One suit', detail: 'The easiest' },
        { value: '2', label: 'Two suits', detail: 'Harder' },
        { value: '4', label: 'Four suits', detail: 'Hardest' },
      ],
      default: '1', // S2
      applies: 'new-game',
    },
  ],
  settingKey: (options) => (options.suits === '4' ? 'suits-4' : options.suits === '2' ? 'suits-2' : 'suits-1'),
  settingLabel: (key) => LABELS[key] ?? 'One suit',
  // S15. Games won are counted by the shell.
  measures: [
    { key: 'score', label: 'Best score', better: 'higher', format: 'points', winsOnly: true, personalBest: true },
    { key: 'moves', label: 'Fewest moves', better: 'lower', format: 'count', winsOnly: true },
    { key: 'seconds', label: 'Fastest win', better: 'lower', format: 'duration', winsOnly: true },
  ],
  winnableDeals: true,
  howToPlay: {
    sections: [
      {
        heading: 'Goal',
        body: ['Build eight complete runs, each going from King down to Ace in one suit. Each finished run leaves the table by itself. Clear all eight to win.'],
      },
      {
        heading: 'The table',
        body: [
          'There are ten columns. Only the end card of each is face up, and the spare cards wait in the stock. Choose one suit (easiest), two suits or four.',
          'The stock shows how many deals are left, and the suits you finish are kept on show too.',
        ],
      },
      {
        heading: 'Your turn',
        body: [
          'You can:',
          {
            list: [
              'Move a card onto any card that is one higher, whatever its suit. A red six may go on a black seven.',
              'Move several cards together, but only if they are the same suit and in order.',
              'Put any card, or any such run, into an empty column.',
              'Tap the stock to deal one new card onto every column. Every column needs a card in it first, unless there are fewer than ten cards left on the table.',
            ],
          },
          'A face-down card turns over by itself once it is uncovered. You can deal from the stock five times.',
          'Mixing suits is allowed and often useful, but try to keep suits together, because mixed cards cannot move as a group.',
        ],
      },
      {
        heading: 'Scoring',
        body: [
          'You start with 500 points, lose one for each move and gain 100 for each suit you clear. The game remembers your best score for each difficulty. Undo and Hint are free whenever you like.',
        ],
      },
    ],
  },
};
