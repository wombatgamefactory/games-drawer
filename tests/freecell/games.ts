// Recorded games of FreeCell, found by search. A move list only fits its own seed.
export interface RecordedGame {
  seed: number;
  moves: string[];
}

/** Won. */
export const WON: RecordedGame = {
  seed: 1,
  moves: [
    'c4>c8 c2>f c3>f c7>f c6>c3 c6>cell1 c6>f c6>f c5>cell2 c5>f c4>cell3 c5>cell4 c6>c1 c5>c6 c5>f c3>f c7>c3',
    'cell1>c7 c8>c1:2 c8>c1 c4>c1 c4>c5 c4>f c3>f c3>c1 c3>f c2>cell1 c2>c4 c2>c3 c2>c4 cell1>c3 c8>cell1 c2>c6',
    'c2>c3 c8>c2 c8>f c8>f c1>f c5>f c6>f c1>f c5>f c6>f cell3>f c1>c5:4 c1>cell3 c3>f c3>f c1>f c1>c8 c1>f c5>f',
    'c6>f c5>f c1>c6 c1>f c3>f c6>c1 c3>f c4>f c3>f c7>f c7>c6 c7>f c5>f c4>f c5>f cell3>f c3>f c4>f c6>f c1>f',
    'c3>f c4>f c7>f cell1>f c1>f c7>f c8>f cell2>f cell4>f c2>f',
  ].join(' ').split(' '),
};

/** Ends with no legal move at all (rule F13). */
export const STUCK: RecordedGame = {
  seed: 1,
  moves: [
    'c2>cell2 c5>cell1 c4>c8 c3>f c5>cell4 c8>cell3 c2>c8 c7>f c6>c3 cell4>f c2>cell4 c8>c2 cell3>c8 c3>cell3',
    'c7>c3 c6>c7 c6>f cell2>f c1>cell2 c6>f cell3>f c4>cell3 c6>c7',
  ].join(' ').split(' '),
};
