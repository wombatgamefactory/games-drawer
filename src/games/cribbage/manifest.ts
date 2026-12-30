import type { GameManifest } from '../../contracts/game';
import { fanArt, miniCard } from '../../ui/tile-art';

/** A figure for the instructions: a few cards in a row. */
const row = (cards: string[], gapBefore = -1): string =>
  `<svg viewBox="0 0 ${cards.length * 50 + (gapBefore >= 0 ? 18 : 0) + 6} 70" width="100%" style="max-width:${cards.length * 62}px" aria-hidden="true">${cards
    .map((card, i) => miniCard(card, 28 + i * 50 + (gapBefore >= 0 && i >= gapBefore ? 18 : 0), 35))
    .join('')}</svg>`;

const LEVELS: Record<string, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };

export const manifest: GameManifest = {
  id: 'cribbage',
  name: 'Cribbage',
  tagline: 'Fifteen two, and first to 121',
  status: 'ready',
  kind: 'opponent',
  tileArt: fanArt(['5S', '5H', 'JD']),
  options: [
    {
      key: 'level',
      label: 'How well the computer plays',
      choices: [
        { value: 'easy', label: 'Easy', detail: 'A relaxed game' },
        { value: 'medium', label: 'Medium', detail: 'A fair match' },
        { value: 'hard', label: 'Hard', detail: 'It counts every chance' },
      ],
      default: 'medium',
      applies: 'new-game',
    },
    {
      key: 'count',
      label: 'Count your own hand first',
      help: 'Say what you make it, then see the count. The app always pegs the right score.',
      choices: [
        { value: 'off', label: 'Off' },
        { value: 'on', label: 'On' },
      ],
      default: 'off',
      applies: 'any-time',
    },
  ],
  settingKey: (options) => (options.level === 'easy' || options.level === 'hard' ? options.level : 'medium'),
  settingLabel: (key) => LEVELS[key] ?? 'Medium',
  // C28
  measures: [
    { key: 'margin', label: 'Biggest winning margin', better: 'higher', format: 'points', winsOnly: true, personalBest: true },
    { key: 'bestHand', label: 'Highest hand or crib', better: 'higher', format: 'points', winsOnly: false },
  ],
  winnableDeals: false,
  soFar: ({ state }) => {
    const hand = (state as { handNo?: number }).handNo ?? 0;
    return hand > 0 ? `Hand ${hand}` : '';
  },
  howToPlay: {
    sections: [
      {
        heading: 'Goal',
        body: ['Be first to score 121 points. The board keeps the score with two pegs each: the front peg is your score.'],
      },
      {
        heading: 'Each deal',
        body: [
          'You get six cards. Keep four and put two face down into the crib, a spare hand that belongs to the dealer. You take turns to deal.',
          'The other player then cuts the pack and a card is turned up: everyone shares it later. If it is a Jack, the dealer scores 2.',
        ],
      },
      {
        heading: 'The play',
        body: [
          'Take turns laying down one card, adding up as you go (picture cards count 10, Aces 1). You may not pass 31. If none of your cards fits, “Go” is said for you and your opponent carries on.',
          {
            list: [
              'Make 15 or 31: 2 points.',
              'Match the rank of the last card: a pair 2, three in a row 6, four in a row 12.',
              'Three or more in a run, in any order: 1 point a card.',
              'The last card before the count starts again: 1 point, unless it made 31.',
            ],
          },
        ],
      },
      {
        heading: 'The show',
        body: [
          'Count your four cards together with the turned-up card. The non-dealer goes first, then the dealer, then the dealer’s crib.',
          {
            list: [
              'Each set adding to 15: 2',
              'Each pair: 2',
              'Runs: 1 a card',
              'Four hand cards of one suit: 4, or 5 with the turned card (the crib needs all five)',
              'A Jack matching the turned card’s suit: 1',
            ],
          },
          { figure: row(['5S', 'JD']), alt: 'A Five and a Jack add to fifteen: two points.' },
          'A Five and a Jack make fifteen: 2 points.',
          { figure: row(['5S', '5H', '5D', 'JC', '5C'], 4), alt: 'Three Fives and the Jack of Clubs, with the Five of Clubs turned up: 29, the best hand there is.' },
          'Three Fives and a Jack, with the fourth Five turned up in the Jack’s suit, is 29: the best hand there is.',
          'The app does all the counting for you, one step at a time. You can also choose to count your own hand first.',
        ],
      },
    ],
  },
};
