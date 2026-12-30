// The history of one solitaire game: every position so far, so that undo is exact and unlimited (G5).
// No screen in here, so it can be tested by itself.
import { replay } from '../engine/engine';
import type { Engine, GameOptions, Move } from '../engine/engine';

export type PlayResult<S> = { ok: true; via: S[] } | { ok: false; reason: string };

export class SolitaireSession<S> {
  private states: S[];
  private moves: Move[];
  /** For each move, whether it was played automatically (G11) after the one before it. */
  private auto: boolean[];
  /** True once any move has been made, even if since undone: the game is then worth recording. */
  touched: boolean;

  private constructor(
    private readonly engine: Engine<S>,
    states: S[],
    moves: Move[],
    touched: boolean,
    automatic: readonly number[] = [],
  ) {
    this.states = states;
    this.moves = moves;
    const marked = new Set(automatic);
    this.auto = moves.map((_move, i) => marked.has(i));
    this.touched = touched;
  }

  static start<S>(engine: Engine<S>, seed: number, options: GameOptions): SolitaireSession<S> {
    return new SolitaireSession(engine, [engine.create(seed, options)], [], false);
  }

  /**
   * Rebuild from a save by replaying its moves. If an update has changed the rules so that they no
   * longer lead to the saved position, trust the position: the player keeps their game and loses only
   * the undo history.
   */
  static resume<S>(
    engine: Engine<S>,
    seed: number,
    options: GameOptions,
    /** `automatic` lists the places in `moves` of automatic plays. Saves from before G11 have none. */
    saved: { moves: Move[]; state: S; touched: boolean; automatic?: readonly number[] },
  ): SolitaireSession<S> {
    try {
      const states = replay(engine, seed, options, saved.moves);
      if (JSON.stringify(states[states.length - 1]) === JSON.stringify(saved.state)) {
        return new SolitaireSession(engine, states, [...saved.moves], saved.touched, saved.automatic);
      }
    } catch {
      // Fall through to the saved position.
    }
    const session = new SolitaireSession(engine, [saved.state], [...saved.moves], true, saved.automatic);
    return session;
  }

  get state(): S {
    return this.states[this.states.length - 1]!;
  }
  get moveList(): Move[] {
    return [...this.moves];
  }
  /** G6 */
  get moveCount(): number {
    return this.moves.length;
  }
  get canUndo(): boolean {
    return this.states.length > 1;
  }

  /** The places in the move list of the plays made automatically, for saving. */
  get automatic(): number[] {
    return this.auto.flatMap((made, i) => (made ? [i] : []));
  }
  /** The positions since the last move that wasn't `idle` (turning the stock, say), that one's result first. */
  since(idle: Move): S[] {
    let from = this.moves.length;
    while (from > 0 && this.moves[from - 1] === idle) from--;
    // After a save that could not be replayed there are fewer positions than moves.
    return this.states.length > this.moves.length ? this.states.slice(from) : [];
  }

  play(move: Move, automatic = false): PlayResult<S> {
    const applied = this.engine.apply(this.state, move);
    if (!applied.ok) return applied;
    this.states.push(applied.state);
    this.moves.push(move);
    this.auto.push(automatic);
    this.touched = true;
    return { ok: true, via: applied.via ?? [] };
  }

  /**
   * G11: after the player's `move`, play every card `safe` names, one at a time until there are none.
   * Returns the positions passed through, the present one (before any of them) first.
   */
  putAway(move: Move, safe: ((state: S, after: Move) => Move | null) | null): S[] {
    const steps = [this.state];
    while (safe && !this.engine.outcome(this.state)) {
      const next = safe(this.state, move);
      if (next === null || !this.play(next, true).ok) break;
      steps.push(this.state);
    }
    return steps;
  }

  /** G11: takes back the player's last move together with the automatic plays that followed it. */
  undo(): boolean {
    if (!this.canUndo) return false;
    let automatic: boolean;
    do {
      this.states.pop();
      this.moves.pop();
      automatic = this.auto.pop()!;
    } while (automatic && this.canUndo);
    return true;
  }

  restart(seed: number, options: GameOptions): void {
    this.states = [this.engine.create(seed, options)];
    this.moves = [];
    this.auto = [];
  }
}
