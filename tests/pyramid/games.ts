// Recorded games of Pyramid, found by search. A move list only fits its own seed and options.
export interface RecordedGame {
  seed: number;
  redeals: '0' | '2' | 'unlimited';
  moves: string[];
}

/** Won, going round the spare cards again on the way. */
export const WON: RecordedGame = {
  seed: 21,
  redeals: '2',
  moves: [
    'stock p7-7+p7-6 p7-5+p7-1 p7-4+stock p7-3+p6-6 p7-2+stock p6-1 turn turn turn turn p6-5+stock p6-3+p5-5',
    'p6-2+stock p5-1 turn p6-4+stock p5-4+waste turn p5-2+stock p4-1+waste turn turn turn p5-3+stock p4-4+stock',
    'turn p4-2+stock p4-3+p3-1 turn p3-3+stock stock turn redeal turn p3-2+stock p2-2+stock turn p2-1+stock turn',
    'turn turn p1-1+stock',
  ].join(' ').split(' '),
};

/** Ends stuck (rule P12) with 11 pyramid cards left. */
export const STUCK: RecordedGame = {
  seed: 1,
  redeals: '0',
  moves: [
    'p7-6+p7-7 p7-3 stock p7-4+p7-5 p6-3+p6-6 turn p6-5+stock turn stock turn turn turn p5-5+stock turn turn',
    'p7-2+stock p6-2+p7-1 p6-1+p6-4 p5-1+waste turn turn turn turn stock p5-2+stock p4-1+stock',
  ].join(' ').split(' '),
};
