import { randomInt } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import { ALPHABET, checkCode, codeInAddress, formatCode, makeCode, normaliseCode, RANDOM_LETTERS } from '../../src/photos/code';

const fresh = () => makeCode((n) => randomInt(n));

describe('the family code', () => {
  test('carries at least 75 bits of chance', () => {
    expect(new Set(ALPHABET).size).toBe(23);
    expect(RANDOM_LETTERS * Math.log2(ALPHABET.length)).toBeGreaterThan(81);
  });

  test('new codes pass their own check and are all different', () => {
    const codes = Array.from({ length: 500 }, fresh);
    for (const code of codes) {
      expect(code).toMatch(new RegExp(`^[${ALPHABET}]{20}$`));
      expect(checkCode(code)).toEqual({ ok: true, code });
    }
    expect(new Set(codes).size).toBe(500);
  });

  test('typing is forgiven: case, spaces, hyphens, look-alikes', () => {
    const code = 'LLOOVVZZSSGGBB';
    expect(normaliseCode('il1| oq0 uv- 2z 5s 6g 8b')).toBe('LLLLOOOVVZZSSGGBB');
    expect(normaliseCode('I1o0UvZ2S5G6b8 — ._')).toBe(code);
    const real = fresh();
    const messy = `  ${formatCode(real).toLowerCase().replaceAll('o', '0').replaceAll('l', '1')} `;
    expect(checkCode(messy)).toEqual({ ok: true, code: real });
    expect(checkCode(formatCode(real).replaceAll('-', ' '))).toEqual({ ok: true, code: real });
  });

  test('any one wrong letter is caught and its group named', () => {
    for (let round = 0; round < 20; round++) {
      const code = fresh();
      for (let at = 0; at < 20; at++) {
        for (const letter of ALPHABET) {
          if (letter === code[at]) continue;
          const typed = code.slice(0, at) + letter + code.slice(at + 1);
          expect(checkCode(typed)).toEqual({ ok: false, problem: 'slip', group: Math.floor(at / 4) + 1 });
        }
      }
    }
  });

  test('two neighbouring letters swapped are caught', () => {
    for (let round = 0; round < 200; round++) {
      const code = fresh();
      for (let at = 0; at < 19; at++) {
        if (code[at] === code[at + 1]) continue;
        const typed = code.slice(0, at) + code[at + 1]! + code[at]! + code.slice(at + 2);
        expect(checkCode(typed).ok).toBe(false);
      }
    }
  });

  test('missing, extra, empty and digits', () => {
    const code = fresh();
    expect(checkCode(code.slice(1))).toEqual({ ok: false, problem: 'short', count: 19 });
    expect(checkCode(`${code}A`)).toEqual({ ok: false, problem: 'long', count: 21 });
    expect(checkCode('  - ')).toEqual({ ok: false, problem: 'empty' });
    expect(checkCode(`${code.slice(1)}7`)).toEqual({ ok: false, problem: 'letters' });
    expect(checkCode(`${code.slice(1)}é`)).toEqual({ ok: false, problem: 'letters' });
  });

  test('a code in the address is recognised, and the app’s own addresses are left alone', () => {
    const code = fresh();
    for (const form of [formatCode(code), `code=${formatCode(code)}`, code.toLowerCase(), formatCode(code).replaceAll('-', '%20'), 'code=cut-short', formatCode(code).slice(0, -1)]) {
      expect(codeInAddress(form), form).not.toBeNull();
    }
    for (const route of ['settings', 'album', 'history', 'how-pieces-work', 'play/klondike?seed=12&draw=3', 'home', '']) {
      expect(codeInAddress(route), route).toBeNull();
    }
  });
});
