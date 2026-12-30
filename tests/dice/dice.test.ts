// The dice the two dice games share.
import { describe, expect, test } from 'vitest';
import { tumbleMs } from '../../src/dice/die';
import { dieSvg, markSvg } from '../../src/dice/face';
import type { DieColour } from '../../src/dice/face';

const COLOURS: DieColour[] = ['red', 'yellow', 'green', 'blue'];

describe('dice', () => {
  test('each face has as many pips as its number, and a blank die none', () => {
    for (let value = 0; value <= 6; value++) expect(dieSvg(value).match(/class="die-pip"/g)?.length ?? 0).toBe(value);
  });

  test('every colour has its own mark, on the die as well, so colour is never the only sign', () => {
    const shapes = COLOURS.map((colour) => /d="([^"]+)"/.exec(markSvg(colour))![1]!);
    expect(new Set(shapes).size).toBe(4);
    for (const [i, colour] of COLOURS.entries()) expect(dieSvg(3, colour)).toContain(shapes[i]!);
    expect(markSvg('white')).toBe('');
  });

  test('no tumble under reduced motion or at the quick speed', () => {
    expect(tumbleMs('normal', true)).toBe(0);
    expect(tumbleMs('quick', false)).toBe(0);
    expect(tumbleMs('normal', false)).toBeGreaterThan(300);
    expect(tumbleMs('relaxed', false)).toBeLessThan(1200);
  });
});
