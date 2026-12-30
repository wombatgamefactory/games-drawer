// Computer against computer, with the figures worth watching. Used by the quick tests and the long run.
import { chooseMove } from '../../src/games/euchre/engine/ai';
import type { Level } from '../../src/games/euchre/engine/ai';
import { legalCards, power, effectiveSuit, winningPlay } from '../../src/games/euchre/engine/cards';
import { euchreEngine, partnerOf, sideOf, sittingOut } from '../../src/games/euchre/engine/euchre';
import type { EuchreState, Seat } from '../../src/games/euchre/engine/euchre';
import { viewFor } from '../../src/games/euchre/engine/view';

export interface Figures {
  games: number;
  wins: [number, number];
  hands: number;
  thrown: number;
  played: number;
  euchred: number;
  alone: number;
  aloneMarch: number;
  march: number;
  round2: number;
  /** Times a partner could have left a sure trick alone, and times they took it anyway. */
  sure: number;
  taken: number;
  slowestMs: number;
  decisions: number;
  totalMs: number;
}

export const newFigures = (): Figures => ({
  games: 0, wins: [0, 0], hands: 0, thrown: 0, played: 0, euchred: 0, alone: 0, aloneMarch: 0, march: 0, round2: 0,
  sure: 0, taken: 0, slowestMs: 0, decisions: 0, totalMs: 0,
});

/**
 * Judged with every card on the table: was the partner already certain to win this trick, and could the seat
 * to play have left it so? Returns null if not, otherwise whether `card` took it off them.
 */
export function tookPartnersTrick(state: EuchreState, card: string): boolean | null {
  if (state.phase !== 'play' || state.trick.length === 0) return null;
  const trumps = state.trumps!;
  const me = state.turn;
  const best = winningPlay(state.trick, trumps);
  if (best.seat !== partnerOf(me)) return null;
  const led = effectiveSuit(state.trick[0]!.card, trumps);
  const mine = power(best.card, trumps, led);
  const toCome = ([0, 1, 2, 3] as Seat[]).filter((s) => sideOf(s) !== sideOf(me) && s !== sittingOut(state) && !state.trick.some((p) => p.seat === s));
  const sure = toCome.every((s) => legalCards(state.hands[s]!, state.trick[0]!.card, trumps).every((c) => power(c, trumps, led) < mine));
  if (!sure) return null;
  const legal = legalCards(state.hands[me]!, state.trick[0]!.card, trumps);
  if (!legal.some((c) => power(c, trumps, led) < mine)) return null;
  return power(card, trumps, led) > mine;
}

/** Plays one game to the end, adding to `figures`. `levels` is by seat. */
export function playGame(seed: number, levels: readonly Level[], figures: Figures, clock?: () => number): EuchreState {
  let state = euchreEngine.create(seed, {});
  for (let moves = 0; !euchreEngine.outcome(state); moves++) {
    if (moves > 3000) throw new Error(`Game ${seed} never ends`);
    const seat = state.turn;
    const deciding = state.phase !== 'trickDone' && state.phase !== 'handDone';
    const from = deciding && clock ? clock() : 0;
    const move = deciding ? chooseMove(viewFor(state, seat), levels[seat]!) : state.phase === 'trickDone' ? 'clear' : 'next';
    if (deciding && clock) {
      let ms = clock() - from;
      // A slow one is usually the machine being busy: the same choice is timed again and the best time kept.
      for (let again = 0; again < 3 && ms > 100; again++) {
        const start = clock();
        chooseMove(viewFor(state, seat), levels[seat]!);
        ms = Math.min(ms, clock() - start);
      }
      figures.slowestMs = Math.max(figures.slowestMs, ms);
      figures.totalMs += ms;
      figures.decisions++;
    }
    if (state.phase === 'play' && levels[seat] !== 'easy') {
      const took = tookPartnersTrick(state, move.split(':')[1]!);
      if (took !== null) {
        figures.sure++;
        if (took) figures.taken++;
      }
    }
    const applied = euchreEngine.apply(state, move);
    if (!applied.ok) throw new Error(`Game ${seed}: ${move} refused: ${applied.reason}`);
    state = applied.state;
    if (state.phase === 'handDone' && move !== 'next') {
      figures.hands++;
      const last = state.last!;
      if (last.kind === 'thrown') figures.thrown++;
      else {
        figures.played++;
        if (last.side !== sideOf(last.maker)) figures.euchred++;
        if (last.alone) figures.alone++;
        if (last.makerTricks === 5) figures.march++;
        if (last.alone && last.makerTricks === 5) figures.aloneMarch++;
        if (state.bids.length > 4) figures.round2++;
      }
    }
  }
  figures.games++;
  figures.wins[state.score[0] > state.score[1] ? 0 : 1]++;
  return state;
}

export function describe(figures: Figures): string {
  const pc = (part: number, whole: number) => `${((100 * part) / Math.max(1, whole)).toFixed(1)}%`;
  return [
    `games ${figures.games}, hands ${figures.hands} (${(figures.hands / Math.max(1, figures.games)).toFixed(1)} a game)`,
    `thrown in ${pc(figures.thrown, figures.hands)}; of hands played: euchred ${pc(figures.euchred, figures.played)}, alone ${pc(figures.alone, figures.played)}, ` +
      `march ${pc(figures.march, figures.played)}, lone march ${pc(figures.aloneMarch, figures.alone)} of lone hands, called in round 2 ${pc(figures.round2, figures.played)}`,
    `partner's sure trick (medium and hard seats): could be left ${figures.sure} times, taken ${figures.taken} (${pc(figures.taken, figures.sure)})`,
    figures.decisions ? `decision time: mean ${(figures.totalMs / figures.decisions).toFixed(1)} ms, slowest ${figures.slowestMs.toFixed(0)} ms` : '',
  ].join('\n');
}
