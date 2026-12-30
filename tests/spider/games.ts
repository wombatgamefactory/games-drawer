// Recorded games of Spider, found by a search kept outside the repo. A move list only fits its own seed and options.
export interface RecordedGame {
  seed: number;
  suits: '1' | '2' | '4';
  moves: string[];
}

/** Won. */
export const WON_ONE_SUIT: RecordedGame = {
  seed: 30,
  suits: '1',
  moves: [
    'c3>c8 c6>c1 c2>c6 deal c10>c1:2 c10>c5 c10>c9 c10>c1 c6>c5 c6>c2:2 c9>c10:2 c6>c9 c4>c1 deal c6>c1:2 c3>c2',
    'c3>c4 c3>c2 c3>c4 c5>c4 c5>c8:4 c3>c5 c3>c7 c6>c3 c5>c6:2 c5>c1 c2>c5:3 c3>c2:2 c5>c3:4 deal c2>c5 c3>c6 c4>c2',
    'c1>c4 c1>c5:4 deal c1>c3 c1>c5:3 c5>c3:4 c3>c5:6 c5>c2:12 c3>c10:4 c2>c3:6 c2>c4 c2>c1 c4>c3:2 c4>c3:5 c4>c5',
    'c2>c3 c8>c1 c8>c1 c4>c8 c4>c6 c1>c6:5 c1>c2:2 c6>c8:6 c8>c4:12 c7>c3 c4>c7 c7>c4:2 c2>c7:3 c5>c2:2 c1>c5 deal',
    'c1>c2 c1>c3 c1>c3 c1>c4 c7>c4 c7>c3:5 c10>c9 c3>c10:8 c7>c8 c7>c9 c6>c5 c7>c6 c1>c9 c7>c1 c2>c1:2 c7>c2',
    'c3>c8:2 c8>c4:4 c8>c5 c8>c3:2 c8>c7 c8>c7 c8>c4 c4>c7:6 c7>c2:9 c9>c2:4 c9>c7:2 c9>c3 c9>c1:2 c9>c5 c1>c9:5',
    'c9>c1:6 c9>c7 c3>c1:3 c5>c1:4 c5>c2 c8>c2 c6>c2:2 c9>c6 c10>c6 c6>c10:4 c10>c2:5 c4>c6:2 c6>c4:4 c7>c10:3',
    'c10>c4:6',
  ].join(' ').split(' '),
};
