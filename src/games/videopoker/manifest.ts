import type { GameManifest } from '../../contracts/game';
import { miniCard, tileSvg } from '../../ui/tile-art';

/** One coin, flat: the only picture of a coin outside the table. */
const coin = (x: number, y: number, r: number): string =>
  `<circle cx="${x}" cy="${y + 2}" r="${r}" fill="#17382c" opacity=".16"/><circle cx="${x}" cy="${y}" r="${r}" fill="#f2c14e" stroke="#8a5a00" stroke-width="1.5"/>` +
  `<circle cx="${x}" cy="${y}" r="${r * 0.62}" fill="none" stroke="#8a5a00" stroke-width="1.2" opacity=".7"/>`;

const art = tileSvg(miniCard('AH', 40, 58, -13, 1.25) + miniCard('AS', 78, 48, 0, 1.25) + miniCard('AD', 116, 58, 13, 1.25) + coin(112, 94, 15) + coin(134, 100, 15));

/** The odds for one coin and for five, for the instructions. */
const oddsFigure = (): string => {
  const rows: [string, number, number][] = [
    ['Royal flush', 250, 4000],
    ['Straight flush', 50, 250],
    ['Four of a kind', 25, 125],
    ['Full house', 9, 45],
    ['Flush', 6, 30],
    ['Straight', 4, 20],
    ['Three of a kind', 3, 15],
    ['Two pairs', 2, 10],
    ['Jacks or better', 1, 5],
  ];
  const cell = (x: number, y: number, text: string | number, anchor: string, bold = false) =>
    `<text x="${x}" y="${y}" text-anchor="${anchor}" style="fill:var(--ink);font-size:11px;font-weight:${bold ? 700 : 500}">${text}</text>`;
  return `<svg viewBox="0 0 260 176" aria-hidden="true"><rect width="260" height="176" rx="9" style="fill:var(--cream-0)"/>${
    cell(14, 18, 'What pays', 'start', true) + cell(178, 18, '1 coin', 'end', true) + cell(246, 18, '5 coins', 'end', true)
  }${rows
    .map(([name, one, five], i) => {
      const y = 37 + i * 16;
      return `<line x1="10" x2="250" y1="${y - 12}" y2="${y - 12}" style="stroke:var(--cream-3)"/>${cell(14, y, name, 'start')}${cell(178, y, one, 'end')}${cell(246, y, five.toLocaleString('en-GB'), 'end')}`;
    })
    .join('')}</svg>`;
};

export const manifest: GameManifest = {
  id: 'videopoker',
  name: 'Video Poker',
  tagline: 'Double your 20 coins',
  status: 'ready',
  // Like a solitaire: it may be left for a new game at any time, and leaving early earns by time.
  kind: 'solitaire',
  tileArt: art,
  options: [],
  settingKey: () => 'standard',
  settingLabel: () => 'Standard',
  measures: [{ key: 'coins', label: 'Most coins', better: 'higher', format: 'count', winsOnly: true, personalBest: true }],
  winnableDeals: false,
  soFar: ({ state }) => {
    const hands = (state as { hands?: number }).hands ?? 0;
    return hands > 0 ? `Hand ${hands}` : '';
  },
  recentWords: (result) => {
    const hands = result.highlights?.hands;
    return typeof hands === 'number' ? `${hands} ${hands === 1 ? 'hand' : 'hands'}` : '';
  },
  howToPlay: {
    sections: [
      {
        heading: 'Goal',
        body: ['Turn your 20 coins into 40. They are only for keeping score, and every game starts again with 20.'],
      },
      {
        heading: 'Your turn',
        body: [
          'Put in from 1 to 5 coins, then tap Deal. The fifth coin deals by itself. You get five cards. Tap the ones you want to hold, then tap Draw. The rest are swapped for new cards, once only. What you have then is your hand.',
        ],
      },
      {
        heading: 'What pays',
        body: [
          'The table on the screen shows what each hand is worth for the coins you put in. The lowest that pays is a pair of Jacks or better, which gives your coins back. From there it goes up: two pairs, three of a kind, a straight (five in a row), a flush (five of one suit), a full house (three of one and two of another), four of a kind, a straight flush, and at the very top a royal flush, from Ten to Ace in one suit. A royal flush pays extra if you put in 5.',
          {
            figure: oddsFigure(),
            alt: 'With 1 coin and with 5 coins: royal flush 250 and 4,000; straight flush 50 and 250; four of a kind 25 and 125; full house 9 and 45; flush 6 and 30; straight 4 and 20; three of a kind 3 and 15; two pairs 2 and 10; pair of Jacks or better 1 and 5.',
          },
        ],
      },
      {
        heading: 'Winning',
        body: [
          'Reach 40 coins and you’ve won. You can finish there, or keep playing to see how big a pile you can make: the win is yours either way. If your coins run out first, the game is over. A game of fewer than ten hands brings pieces of your picture by time, so it may bring none.',
        ],
      },
      {
        heading: 'Tip',
        body: ['Tap Hint to see which cards are best to hold. It’s free.'],
      },
    ],
  },
};
