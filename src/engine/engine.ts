// The contract every rules engine meets. Pure: no DOM, clock, storage or Math.random in this folder
// or in any src/games/<id>/engine folder (tests/foundation/purity.test.ts checks).

/**
 * A move is a short string in a grammar each engine documents at the top of its file ("c3>c5:2",
 * "stock"). Strings keep saves and bug reports small and make tests easy to read.
 */
export type Move = string;

/** Option key to chosen value. Always strings. */
export type GameOptions = Readonly<Record<string, string>>;

export type Applied<S> =
  | {
      ok: true;
      state: S;
      /** States passed through on the way, for the view to show in turn (a run completed, then taken away). */
      via?: S[];
    }
  | { ok: false; reason: string };

export interface Engine<S> {
  readonly id: string;
  /** Raise when a change to the rules or state shape means older saves can't be replayed. */
  readonly version: number;
  /** The same seed and options always give the same game. */
  create(seed: number, options: GameOptions): S;
  /**
   * Carry out a move, returning a NEW state. Never changes `state`. A refusal gives a plain-words
   * reason fit to show the player. Moves by AI players go through here too, so that seed, options and
   * move list always rebuild the position.
   */
  apply(state: S, move: Move): Applied<S>;
  /** Every legal move now. Used by tests, audits and tools. */
  legalMoves(state: S): Move[];
  /** Null while the game goes on. */
  outcome(state: S): { won: boolean } | null;
}

/** Rebuild a position. Throws if a move is refused. */
export function replay<S>(engine: Engine<S>, seed: number, options: GameOptions, moves: readonly Move[]): S[] {
  const states = [engine.create(seed, options)];
  for (const [index, move] of moves.entries()) {
    const applied = engine.apply(states[index] as S, move);
    if (!applied.ok) throw new Error(`Move ${index + 1} (${move}) was refused: ${applied.reason}`);
    states.push(applied.state);
  }
  return states;
}
