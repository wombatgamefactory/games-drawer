import type { GameManifest } from '../../contracts/game';
import { fanArt, miniCard } from '../../ui/tile-art';

/** The seven trumps in order, with hearts as trumps (rule E2). */
const trumpOrder = (): string => {
  const cards: [string, string, number, number][] = [
    ['JH', 'right bower', 45, 36], ['JD', 'left bower', 130, 36], ['AH', 'Ace', 215, 36], ['KH', 'King', 300, 36],
    ['QH', 'Queen', 87, 134], ['TH', '10', 172, 134], ['9H', '9', 257, 134],
  ];
  return `<svg viewBox="0 0 345 196" aria-hidden="true">${cards
    .map(
      ([card, name, x, y], i) =>
        `${miniCard(card, x, y)}<text x="${x}" y="${y + 47}" text-anchor="middle" style="fill:var(--on-green);font-size:11.5px;font-weight:700">${i + 1}. ${name}</text>`,
    )
    .join('')}</svg>`;
};

const LEVELS: Record<string, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };

export const manifest: GameManifest = {
  id: 'euchre',
  name: 'Euchre',
  tagline: 'You and a partner against two',
  status: 'ready',
  kind: 'opponent',
  tileArt: fanArt(['AH', 'JH', 'JD']),
  options: [
    {
      key: 'level',
      label: 'How well the others play',
      choices: [
        { value: 'easy', label: 'Easy', detail: 'Relaxed opponents' },
        { value: 'medium', label: 'Medium', detail: 'A fair game' },
        { value: 'hard', label: 'Hard', detail: 'They count the cards' },
      ],
      default: 'medium',
      applies: 'new-game',
    },
  ],
  // Records are kept for each level: a big win over Easy players says little about Hard ones.
  settingKey: (options) => (options.level! in LEVELS ? options.level! : 'medium'),
  settingLabel: (key) => LEVELS[key] ?? 'Medium',
  measures: [{ key: 'margin', label: 'Biggest winning margin', better: 'higher', format: 'points', winsOnly: true, personalBest: true }],
  winnableDeals: false,
  soFar: ({ state }) => {
    const hand = (state as { tally?: { hands?: number } }).tally?.hands ?? 0;
    return hand > 0 ? `Hand ${hand}` : '';
  },
  howToPlay: {
    sections: [
      {
        heading: 'Goal',
        body: ['You and your partner, sitting opposite, aim to reach 10 points before the other pair.'],
      },
      {
        heading: 'The cards',
        body: [
          'Only 9, 10, Jack, Queen, King and Ace are used. One suit is chosen as trumps and beats the others.',
          'The highest trump is its Jack (the right bower). Next is the other Jack of the same colour (the left bower), which counts as a trump in every way. Then Ace, King, Queen, 10, 9.',
          { figure: trumpOrder(), alt: 'With hearts as trumps, from highest: Jack of Hearts (right bower), Jack of Diamonds (left bower), then Ace, King, Queen, 10 and 9 of Hearts.' },
        ],
      },
      {
        heading: 'Choosing trumps',
        body: [
          'Everyone gets five cards and one more is turned up. In turn, each may accept its suit or pass. If accepted, the dealer takes that card and throws one away.',
          'If the dealer is your partner, you may accept only by playing alone, called “turning it down”. The dealer then sits out and the turned-up card is not used.',
          'If all pass, each may name a different suit or pass. If all pass again, the next player deals.',
          'The side choosing trumps must win at least three of the five tricks. With a strong hand, the chooser may “go alone”, and their partner sits out.',
        ],
      },
      {
        heading: 'Your turn',
        body: [
          'Play one card. You must follow the suit led if you can; otherwise play anything. The highest trump wins, or else the highest card of the suit led. The winner leads next.',
          'The player on the dealer’s left leads first. Against someone going alone, the player on their left leads.',
          'Tap the table to move things along.',
        ],
      },
      {
        heading: 'Scoring',
        body: [
          'Three or four tricks score 1; all five score 2, or 4 if alone. If the choosers fail to win three, their opponents score 2. That is being euchred.',
        ],
      },
    ],
  },
};
