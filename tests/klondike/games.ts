// Recorded games of Klondike, found by search. A move list only fits its own seed and options.
export interface RecordedGame {
  seed: number;
  draw: '1' | '3';
  moves: string[];
}

/** Won. */
export const WON_DRAW_1: RecordedGame = {
  seed: 4,
  draw: '1',
  moves: [
    'c5>f c4>f c6>f c6>f c6>c5 c7>c2 stock stock w>c4 c5>c4:2 stock w>f stock w>c6 stock stock stock stock w>f w>c5',
    'stock stock w>c4 c6>c4:2 stock stock w>c5 c3>c5 c4>c3:7 c4>c6 c5>c4:4 c1>f c3>c1:8 c2>c3:2 c7>c2 stock w>f',
    'stock stock stock w>f c4>f w>f w>c3 stock w>c6 stock stock w>c5 stock w>c2 stock stock stock w>f stock w>c5',
    'stock stock w>c2 c7>c2 stock w>f c1>f c3>f stock stock stock w>c5 c7>c5 c7>f c4>f c6>f w>f c4>f c6>f c6>f',
    'c5>c7:5 c6>f c7>c6:6 stock w>f stock w>f c4>f c1>f c3>f c2>f c4>f c1>f c3>f c2>f c3>f c5>f c6>f c1>f c6>f c1>f',
    'c1>f c6>f c6>f c1>f w>f stock w>f c1>f c2>f c6>f c7>f c2>f c2>f c6>f',
  ].join(' ').split(' '),
};

/** Won. */
export const WON_DRAW_3: RecordedGame = {
  seed: 2,
  draw: '3',
  moves: [
    'c3>f c7>f c2>c1 c6>c7 c6>c7 stock stock stock stock stock w>c1 stock stock w>f w>c3 w>c1 stock stock stock',
    'stock w>c1 w>f c2>f c7>c2:3 stock stock stock w>c4 c6>c4 c6>f c5>f c6>f w>c6 stock w>f c7>f c1>c6:5 stock w>c1',
    'w>f c3>c5 c3>f c4>c2:3 c3>f c6>f c5>f c4>f c6>f c5>f c7>c4 stock stock w>c3 w>f c6>f c6>f c7>f c4>c3:2 c5>c7',
    'c4>f stock stock w>f stock w>c1 w>c7 w>f w>f w>f c6>f c2>f c6>f c2>f c7>f c2>f c3>f c7>c3:2 c5>c7 c5>f c7>f',
    'stock w>f c2>f w>f c2>f w>f w>f c3>f w>f c2>f c6>f c7>f c3>f c1>f c3>f c1>f c3>f',
  ].join(' ').split(' '),
};

/** Ends with no helpful move left (rule K15). */
export const STUCK: RecordedGame = {
  seed: 202,
  draw: '3',
  moves: [
    'c5>c3 c3>c7:2 c3>f c1>f stock stock stock stock w>c4 w>f stock w>c7',
  ].join(' ').split(' '),
};
