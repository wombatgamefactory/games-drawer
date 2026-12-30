// Where everything goes. Worked out in pixels, then handed to the card table in its card units, so that
// the board and panels (ordinary elements) and the cards always agree.
import { CARD_RATIO, EDGE } from '../../table/layout';
import type { PilePlace, TableLayout, TableSpace } from '../../table/layout';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Arrangement {
  table: TableLayout;
  board: Box;
  boardUpright: boolean;
  theirTag: { x: number; y: number };
  yourTag: { x: number; y: number };
  /** The middle of the line that says what to do; it grows upwards from `bottom`. */
  dock: { x: number; bottom: number; w: number };
  count: { x: number; y: number; size: number };
  callout: Box;
  /** Where the labels beside the crib and the cut card sit: their right edge and middle. */
  cribLabel: { x: number; y: number; w: number };
  starterLabel: { x: number; y: number; w: number };
  cutLabels: [{ x: number; y: number; w: number }, { x: number; y: number; w: number }];
  spread: Box;
  panel: Box;
  cardWidth: number;
}

export interface Situation {
  /** Counting hands, rather than playing them. */
  show: boolean;
  /** Who has the crib: it lies on their side. */
  cribIsMine: boolean;
  /** The pack is spread out to be cut. */
  spread: boolean;
}

export function arrange(space: TableSpace, now: Situation): Arrangement {
  const { width: W, height: H } = space;
  const upright = space.orientation === 'portrait';
  const pad = EDGE;

  const sideBoard = upright ? 0 : Math.round(Math.max(150, Math.min(240, W * 0.2)));
  const ax = upright ? pad : sideBoard + pad * 2;
  const aw = W - ax - pad;
  const cw = Math.floor(2 * Math.max(30, Math.min(140, aw / (upright ? 6.3 : 7), H / (upright ? 8 : 5.5)))) / 2;
  const ch = cw * CARD_RATIO;

  const theirScale = 0.55;
  const theirBottom = pad + ch * theirScale;
  const board: Box = upright
    ? { x: pad, y: theirBottom + 8, w: W - pad * 2, h: Math.round(Math.max(96, Math.min(W * 0.28, H * 0.2))) }
    : { x: pad, y: pad, w: sideBoard, h: H - pad * 2 };

  const middle = ax + aw / 2;
  const handTop = H - pad - ch;
  const dockBottom = handTop - 14;

  // The band where cards are played.
  const top = upright ? board.y + board.h + 8 : theirBottom + 10;
  const bottom = dockBottom - 58;
  const band = bottom - top;
  const playScale = Math.min(0.8, Math.max(0.5, (band - 10) / (2 * ch)));
  const pw = cw * playScale;
  const ph = ch * playScale;
  const theirRow = top + Math.max(0, (band - 2 * ph - 10) / 2);
  const myRow = theirRow + ph + 10;
  const playedMiddle = ax + aw * (upright ? 0.46 : 0.44);
  const countSize = Math.round(Math.max(68, Math.min(128, aw * 0.15)));
  const leftColumn = Math.max(countSize, playedMiddle - ax - (pw * 2.9) / 2 - 8);
  const countX = ax + leftColumn / 2;
  const countY = theirRow + countSize / 2 + 4;
  const cribX = ax + aw - pw - (upright ? 6 : 18);
  const cribY = now.cribIsMine ? myRow : theirRow;
  const otherY = now.cribIsMine ? theirRow : myRow;
  const labelWidth = Math.max(60, Math.min(150, cribX - (playedMiddle + (pw * 2.9) / 2) - 8));

  // Counting: the hand and the cut card side by side, with the panel below.
  const showCard = Math.min(cw * 1.05, aw / 5.7);
  const showScale = showCard / cw;
  const showTop = upright ? board.y + board.h + 18 : pad + 8;
  const showLeft = ax + (aw - showCard * 5.55) / 2;
  const panelTop = showTop + showCard * CARD_RATIO + 16;

  const tableWidth = W - EDGE * 2;
  const unit = cw + 0.001;
  const left = EDGE + (tableWidth - (tableWidth / unit) * cw) / 2;
  const x = (px: number) => (px - left) / cw;
  const y = (px: number) => (px - EDGE) / ch;

  const pile = (id: string, label: string, px: number, py: number, extra: Partial<PilePlace> = {}): PilePlace => ({
    id,
    label,
    x: x(px),
    y: y(py),
    ...extra,
  });
  const played = { centred: true, scale: playScale, hidden: now.show, fan: { direction: 'right', up: 0.63, down: 0.63 } } as const;
  const piles: PilePlace[] = [
    pile('deck', 'The pack', now.show ? showLeft + showCard * 4.55 : cribX, now.show ? showTop : otherY, {
      scale: now.show ? showScale : playScale,
      hidden: now.show || now.spread,
    }),
    pile('cut-you', 'Your cut card', playedMiddle, myRow, { centred: true, scale: playScale }),
    pile('cut-them', 'The computer’s cut card', playedMiddle, theirRow, { centred: true, scale: playScale }),
    pile('hand', 'Your hand', middle, handTop, { centred: true, fan: { direction: 'right', up: 1.04, down: 1.04 } }),
    pile('theirs', 'The computer’s hand', middle, pad, { centred: true, scale: theirScale, hidden: now.show, fan: { direction: 'right', up: 0.5, down: 0.5 } }),
    pile('their-played', 'Cards the computer has played', playedMiddle, theirRow, played),
    pile('your-played', 'Cards you have played', playedMiddle, myRow, played),
    pile('crib', 'The crib', now.show ? showLeft : cribX, now.show ? showTop : cribY, { scale: now.show ? showScale : playScale, hidden: now.show, layer: 1 }),
    pile('show', 'The hand being counted', showLeft, showTop, { scale: showScale, fan: { direction: 'right', up: 1.06, down: 1.06 } }),
    pile('starter', 'The cut card', now.show ? showLeft + showCard * 4.55 : cribX, now.show ? showTop : otherY, {
      scale: now.show ? showScale : playScale,
      layer: 2,
    }),
  ];

  // The spread pack stops short of the crib and its label.
  const spreadRight = cribX - Math.min(140, labelWidth) - 14;
  const spreadWidth = Math.min(spreadRight - ax, 660);
  return {
    table: { width: tableWidth / unit, height: (H - EDGE * 2) / (unit * CARD_RATIO), maxCardWidth: cw, piles },
    board,
    boardUpright: !upright,
    theirTag: { x: ax + 4, y: pad + 2 },
    // Above the line of instructions, clear of a full hand of six. On a narrow screen the line may wrap,
    // and the count's words take the left, so the plate goes higher and to the right.
    yourTag: W < 560 ? { x: W - 156, y: handTop - 164 } : { x: ax + 4, y: handTop - 118 },
    dock: { x: middle, bottom: H - dockBottom, w: aw },
    count: { x: countX, y: countY, size: countSize },
    callout: { x: ax, y: countY + countSize / 2 + 8, w: leftColumn, h: 90 },
    cribLabel: { x: cribX - 8, y: cribY + ph / 2, w: labelWidth },
    starterLabel: { x: cribX - 8, y: otherY + ph / 2, w: labelWidth },
    cutLabels: [
      { x: playedMiddle - pw / 2 - 12, y: myRow + ph / 2, w: 150 },
      { x: playedMiddle - pw / 2 - 12, y: theirRow + ph / 2, w: 150 },
    ],
    spread: { x: ax + (spreadRight - ax - spreadWidth) / 2, y: theirRow + (2 * ph + 10 - ch) / 2, w: spreadWidth, h: ch },
    panel: { x: ax, y: panelTop, w: aw, h: H - panelTop - pad },
    cardWidth: cw,
  };
}
