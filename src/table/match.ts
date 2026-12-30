// Runs a game with computer players: whose turn it is, pauses that can be read, saving after every move,
// resuming in the middle of a turn, and the end. The game supplies the rules, the AI and the drawing.
import type { EndReport, GameContext } from '../contracts/game';
import type { SettingsReader } from '../contracts/settings';
import type { Engine, Move } from '../engine/engine';

const PAUSES = {
  /** Between two small steps. */
  beat: { relaxed: 550, normal: 320, quick: 140 },
  /** A computer player making up its mind. */
  think: { relaxed: 1200, normal: 750, quick: 350 },
  /** Long enough to take in a finished trick or a score. */
  read: { relaxed: 2600, normal: 1600, quick: 800 },
} as const;
export type Pause = keyof typeof PAUSES;

/** Pauses that follow the speed setting and stop cleanly. */
export class Pacer {
  private release: ((finished: boolean) => void) | null = null;
  private stopped = false;

  constructor(private readonly settings: SettingsReader) {}

  /** Resolves true after the pause, or false if the game was closed meanwhile: then do nothing more. */
  wait(pause: Pause | number): Promise<boolean> {
    if (this.stopped) return Promise.resolve(false);
    const ms = typeof pause === 'number' ? pause : PAUSES[pause][this.settings.get('speed')];
    return new Promise((resolve) => {
      const timer = window.setTimeout(() => this.release?.(true), ms);
      this.release = (finished) => {
        window.clearTimeout(timer);
        this.release = null;
        resolve(finished);
      };
    });
  }

  /** The player tapped to move things along. */
  hurry(): void {
    this.release?.(true);
  }

  stop(): void {
    this.stopped = true;
    this.release?.(false);
  }
}

export interface AutoTurn<S> {
  /** Choose a move. Give an AI only what its seat may know, never the whole state. */
  choose(state: S): Move | Promise<Move>;
  /** Default `think`. Use `beat` or 0 for bookkeeping that isn't anyone's decision. */
  pause?: Pause | number;
}

export interface MatchOptions<S> {
  engine: Engine<S>;
  context: GameContext<S>;
  /** `player` to wait for a touch; otherwise the move to make for them. */
  next(state: S): 'player' | AutoTurn<S>;
  /**
   * Draw a position. `move` is what led to it, or null at the start or on resuming (draw at once, without
   * animation). The next turn waits for the promise, so show a trick, pause with `pacer.wait('read')`,
   * then clear it here.
   */
  show(state: S, step: { move: Move | null; before: S | null; pacer: Pacer }): Promise<void> | void;
  /** Called whenever the match starts waiting for the player: enable cards, set the prompt. */
  waiting?(state: S): void;
  /** Final facts for the result. */
  report(state: S): Omit<EndReport, 'ending' | 'moves'>;
}

interface Extra {
  touched: boolean;
}

export class TableMatch<S> {
  readonly pacer: Pacer;
  private current: S;
  private readonly moves: Move[];
  private touched = false;
  private turn: 'player' | 'busy' | 'over' = 'busy';
  private stopped = false;

  constructor(private readonly options: MatchOptions<S>) {
    const { engine, context } = options;
    const { resume, seed } = context.game;
    this.pacer = new Pacer(context.settings);
    this.moves = [...(resume?.moves ?? [])];
    this.current = resume ? resume.state : engine.create(seed, context.game.options);
    this.touched = (resume?.extra as Extra | undefined)?.touched ?? false;
  }

  get state(): S {
    return this.current;
  }
  /** True while it is the player's turn and nothing is moving. */
  get awaitingPlayer(): boolean {
    return this.turn === 'player';
  }

  async start(): Promise<void> {
    this.save();
    await this.options.show(this.current, { move: null, before: null, pacer: this.pacer });
    await this.run();
  }

  /** The player's move. False, with a toast saying why, if it isn't allowed. */
  play(move: Move): boolean {
    if (this.turn !== 'player' || this.stopped) return false;
    const applied = this.options.engine.apply(this.current, move);
    if (!applied.ok) {
      this.options.context.ui.toast(applied.reason, { tone: 'refuse' });
      return false;
    }
    this.touched = true;
    this.turn = 'busy';
    void this.advance(move, applied.state).then(() => this.run());
    return true;
  }

  private async advance(move: Move, state: S): Promise<void> {
    const before = this.current;
    this.current = state;
    this.moves.push(move);
    this.save();
    await this.options.show(state, { move, before, pacer: this.pacer });
  }

  private async run(): Promise<void> {
    const { engine, context } = this.options;
    while (!this.stopped) {
      const outcome = engine.outcome(this.current);
      if (outcome) {
        this.turn = 'over';
        context.finish({ ...this.options.report(this.current), ending: outcome.won ? 'won' : 'natural', moves: this.moves.length });
        return;
      }
      const next = this.options.next(this.current);
      if (next === 'player') {
        this.turn = 'player';
        this.options.waiting?.(this.current);
        return;
      }
      const [move, finished] = await Promise.all([next.choose(this.current), this.pacer.wait(next.pause ?? 'think')]);
      if (!finished || this.stopped) return;
      const applied = engine.apply(this.current, move);
      if (!applied.ok) throw new Error(`A computer player chose a move the rules refuse: ${move} (${applied.reason})`);
      await this.advance(move, applied.state);
    }
  }

  private save(): void {
    this.options.context.save(this.snapshot());
  }

  // ---------- for MountedGame ----------

  snapshot() {
    const extra: Extra = { touched: this.touched };
    return { moves: [...this.moves], state: this.current, extra };
  }

  leave(): EndReport | null {
    if (!this.touched) return null;
    return { ...this.options.report(this.current), ending: 'early', moves: this.moves.length };
  }

  stop(): void {
    this.stopped = true;
    this.pacer.stop();
  }
}
