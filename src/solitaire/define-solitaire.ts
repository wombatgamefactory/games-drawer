// Turns a solitaire engine and a layout into a complete game: taps, drags, undo, hints, automatic safe
// plays, restart, finish, the notices of a lost game, saving and the end of the game. Klondike is the
// model to copy.
import type { AskOptions, EndReport, GameContext, GameManifest, GameModule, MountedGame } from '../contracts/game';
import type { Move } from '../engine/engine';
import type { Hint, SolitaireEngine, Spot } from '../engine/solitaire';
import type { TableLayout, TableSpace } from '../table/layout';
import { CardStage } from '../table/stage';
import type { ShowOptions } from '../table/stage';
import { wait } from '../ui/dom';
import { SolitaireSession } from './session';
import './solitaire.css';

export interface SolitaireDefinition<S> {
  manifest: GameManifest;
  engine: SolitaireEngine<S>;
  /** Called on every redraw and turn of the iPad, so it may look at the state (three waste cards, say). */
  layout(space: TableSpace, state: S): TableLayout;
  /**
   * `setting` (default) follows the player's "Tapping a card" choice. `choose` always picks the card up
   * and waits for a second tap, which suits pairing games such as Pyramid.
   */
  tap?: 'setting' | 'choose';
  /** The pile cards are dealt from when a game starts. Default: the first pile. */
  dealFrom?: string;
  /** Added after the move count at the top: "2 cards left". */
  status?(state: S): string;
  /**
   * A line on the table that says what to do, kept right while cards are chosen: "9 chosen. Find a 4."
   * `label` is the id of one of the layout's labels. With a prompt, choosing a card that has nowhere to
   * go needs no message of its own.
   */
  prompt?: { label: string; text(state: S, chosen: Spot | null): string };
  /** Once, when the table is made: pin things of the game's own. */
  setUp?(stage: CardStage): void;
  /** Each time a position is drawn, passing ones included: bring the game's own marks and words up to date. */
  dress?(stage: CardStage, state: S): void;
  /**
   * A position on the way to the next one (the engine's `via`) is on the table. Resolve when it has been
   * seen; the options returned are used to draw what comes next.
   */
  passing?(stage: CardStage, state: S): Promise<ShowOptions | void> | void;
  /** The game's own words for the stuck notice (G9). */
  stuckNotice?(state: S): { title: string; message: string };
  /** Extra measures and highlights for the result, on top of moves and time. */
  result?(state: S, moves: Move[]): Pick<EndReport, 'measures' | 'highlights' | 'summary'>;
  /** After an ordinary move has been shown: a chance for a small celebration of the game's own. */
  afterMove?(stage: CardStage, before: S, after: S): Promise<void> | void;
}

interface Extra {
  touched: boolean;
  /** "Keep looking" was chosen, and the game has been stuck ever since. */
  stuckSeen: boolean;
  /** G11: which moves were played automatically. Saves made before it have none. */
  automatic?: number[];
  /** G13: the "right through the deck" notice has been answered since a card was last played. */
  deckSeen?: boolean;
}

export function defineSolitaire<S>(definition: SolitaireDefinition<S>): GameModule<S> {
  return {
    manifest: definition.manifest,
    engine: definition.engine,
    mount: (context) => new SolitaireGame(definition, context),
  };
}

const movesText = (count: number): string => `${count} ${count === 1 ? 'move' : 'moves'}`;

/** The move that only turns the stock over: everything else plays a card (G13). */
const TURN = 'stock';

class SolitaireGame<S> implements MountedGame<S> {
  private readonly session: SolitaireSession<S>;
  private readonly stage: CardStage;
  private chosen: Spot | null = null;
  private stuckSeen = false;
  private deckSeen = false;
  /** G12: the suggestions for this position, and which comes next. */
  private advice: { list: Hint[]; next: number } | null = null;
  /** Counts drawings, so that a sequence still being shown knows it has been overtaken. */
  private drawing = 0;
  /** Cards are still on their way, one after another. */
  private unfolding = false;
  private noticeOpen = false;
  /** Finishing by itself, or over: touches are ignored. */
  private busy = false;
  private over = false;
  private gone = false;

  constructor(
    private readonly definition: SolitaireDefinition<S>,
    private readonly context: GameContext<S>,
  ) {
    const { engine } = definition;
    const { seed, options, resume } = context.game;
    const extra = resume?.extra as Extra | undefined;
    this.session = resume
      ? SolitaireSession.resume(engine, seed, options, {
          moves: resume.moves,
          state: resume.state,
          touched: extra?.touched ?? resume.moves.length > 0,
          automatic: extra?.automatic,
        })
      : SolitaireSession.start(engine, seed, options);
    this.stuckSeen = extra?.stuckSeen ?? false;
    this.deckSeen = extra?.deckSeen ?? false;

    this.stage = new CardStage(context.root, {
      layout: (space) => definition.layout(space, this.session.state),
      settings: context.settings,
      reducedMotion: () => context.platform.reducedMotion(),
      handlers: {
        tap: (at) => this.tap(at),
        grab: (at) => {
          if (this.locked) return { ok: false, reason: '' };
          this.catchUp();
          return engine.grab(this.session.state, at);
        },
        dropPiles: (at) => engine.targets(this.session.state, at),
        drop: (at, pile) => this.drop(at, pile),
        refused: (at, pile, reason) => this.refuse(at, reason ?? (pile ? engine.whyNot(this.session.state, at, pile) : '')),
      },
    });
    definition.setUp?.(this.stage);

    const piles = engine.piles(this.session.state);
    const dealt = resume ? this.stage.show(piles, { animate: false }) : this.stage.deal(piles, definition.dealFrom ?? piles[0]!.id);
    this.dress(this.session.state);
    this.refreshChrome();
    this.save();
    // A finished game whose ending was never recorded, because the app was closed at that very moment.
    if (engine.outcome(this.session.state)) void this.end(dealt);
    // A deal can be stuck from the start.
    else void dealt.then(() => !this.gone && this.lookForTrouble());
  }

  private get locked(): boolean {
    return this.busy || this.over;
  }

  // ---------- drawing ----------

  private draw(state: S, options?: ShowOptions): Promise<void> {
    const shown = this.stage.show(this.definition.engine.piles(state), options);
    this.dress(state);
    return shown;
  }

  private dress(state: S): void {
    const { prompt, dress } = this.definition;
    if (prompt) this.stage.setText(prompt.label, prompt.text(state, this.chosen));
    dress?.(this.stage, state);
  }

  /** Draw the present position, dropping whatever was still being shown. */
  private redraw(options?: ShowOptions): Promise<void> {
    this.drawing++;
    this.unfolding = false;
    return this.draw(this.session.state, options);
  }

  /** The player has touched something: the cards still on their way arrive at once. */
  private catchUp(): void {
    if (this.unfolding) void this.redraw();
  }

  /**
   * Show a move: first any positions passed on the way, then the move itself, then each automatic play,
   * the next setting off before the last has landed. Resolves when still, or when overtaken.
   */
  private async unfold(passed: S[], steps: S[]): Promise<void> {
    const turn = ++this.drawing;
    this.unfolding = steps.length > 1;
    let options: ShowOptions | undefined;
    for (const state of passed) {
      await this.draw(state);
      if (this.gone || turn !== this.drawing) return;
      options = (await this.definition.passing?.(this.stage, state)) || undefined;
      if (this.gone || turn !== this.drawing) return;
    }
    let shown = this.draw(steps[0]!, options);
    for (const state of steps.slice(1)) {
      await wait(Math.max(90, this.stage.moveMs * 0.65));
      if (this.gone || turn !== this.drawing) return;
      shown = this.draw(state);
    }
    await shown;
    if (turn === this.drawing) this.unfolding = false;
  }

  // ---------- touches ----------

  private tap(at: Spot): void {
    if (this.locked) return;
    this.catchUp();
    const { engine } = this.definition;
    const { state } = this.session;
    const chosen = this.chosen;
    // A card that has since gone up by itself.
    if (at.index >= 0 && at.index >= (engine.piles(state).find((p) => p.id === at.pile)?.cards.length ?? 0)) return;

    if (chosen) {
      if (at.pile === '') return this.choose(null);
      const target = engine.targets(state, chosen).find((t) => t.pile === at.pile || t.also?.includes(at.pile));
      if (chosen.pile === at.pile) {
        this.choose(null);
        // A second tap on the same card plays it to the best place; on another card of the pile, chooses that.
        if (chosen.index !== at.index) return this.pickUp(at);
        const best = this.definition.tap === 'choose' ? undefined : engine.targets(state, chosen).find((t) => !t.dragOnly);
        if (best) this.play(best.move);
        return;
      }
      this.choose(null);
      if (target) return this.play(target.move);
      const press = engine.press(state, at.pile);
      if (press?.ok) return this.play(press.move);
      this.refuse(chosen, engine.whyNot(state, chosen, at.pile));
      // Their next idea is probably the card they just touched.
      const grab = at.index >= 0 ? engine.grab(state, at) : null;
      if (grab?.ok) this.choose(at);
      return;
    }

    if (at.pile === '') return;
    const press = engine.press(state, at.pile);
    if (press) {
      if (press.ok) this.play(press.move);
      else this.context.ui.toast(press.reason, { tone: 'refuse' });
      return;
    }
    this.pickUp(at);
  }

  /** First tap on a card. */
  private pickUp(at: Spot): void {
    if (at.index < 0) return;
    const { engine, tap } = this.definition;
    const { state } = this.session;
    const grab = engine.grab(state, at);
    if (!grab.ok) return this.refuse(at, grab.reason);
    const targets = engine.targets(state, at);
    if (tap === 'choose' || this.context.settings.get('tap') === 'choose') return this.choose(at);
    const best = targets.find((t) => !t.dragOnly);
    if (best) return this.play(best.move);
    if (targets.length > 0) return this.choose(at);
    this.refuse(at, engine.nowhere(state, at));
  }

  private choose(at: Spot | null): void {
    const { engine, prompt } = this.definition;
    const { state } = this.session;
    this.chosen = at;
    this.dress(state);
    if (!at) {
      this.stage.clearMarks();
      this.refreshChrome();
      return;
    }
    const targets = engine.targets(state, at);
    this.stage.showHint([]);
    this.stage.select(this.cardsFrom(at));
    // Every place it can go is lit (G12).
    this.stage.showTargets(targets.map((t) => t.pile));
    if (!prompt && targets.length === 0) this.context.ui.toast(engine.nowhere(state, at), { tone: 'refuse' });
  }

  private cardsFrom(at: Spot): string[] {
    const { engine } = this.definition;
    const grab = engine.grab(this.session.state, at);
    const pile = engine.piles(this.session.state).find((p) => p.id === at.pile);
    const count = grab.ok ? grab.count : 1;
    return pile?.cards.slice(at.index, at.index + count).map((card) => card.id) ?? [];
  }

  private drop(at: Spot, pile: string): void {
    const target = this.definition.engine.targets(this.session.state, at).find((t) => t.pile === pile || t.also?.includes(pile));
    this.chosen = null;
    if (target && !this.locked) this.play(target.move);
    else void this.redraw();
  }

  private refuse(at: Spot, reason: string): void {
    if (!reason) return;
    if (at.index >= 0) this.stage.shake(this.cardsFrom(at));
    this.context.ui.toast(reason, { tone: 'refuse' });
  }

  // ---------- moves ----------

  /**
   * Make a move, and after it every safe play if the setting asks (G11). The position and the save are
   * complete at once; only the drawing takes its time, so the next touch is never kept waiting.
   */
  private play(move: Move, safePlays = this.context.settings.get('safeCards')): void {
    const { engine, afterMove } = this.definition;
    const before = this.session.state;
    const played = this.session.play(move);
    this.stage.clearMarks();
    this.chosen = null;
    this.advice = null;
    if (!played.ok) {
      this.context.ui.toast(played.reason, { tone: 'refuse' });
      void this.redraw();
      return;
    }
    const steps = this.session.putAway(move, safePlays && engine.safePlay ? engine.safePlay : null);
    if (move !== TURN) this.deckSeen = false;
    this.save();
    const count = this.session.moveCount;
    const shown = this.unfold(played.via, steps);
    if (engine.outcome(this.session.state)) {
      void this.end(shown);
      return;
    }
    this.refreshChrome();
    void shown.then(async () => {
      // Another move, or an undo, has overtaken this one.
      if (this.gone || this.over || this.session.moveCount !== count) return;
      await afterMove?.(this.stage, before, this.session.state);
      if (!this.gone && this.session.moveCount === count) this.lookForTrouble();
    });
  }

  private undo(): void {
    if (this.locked || !this.session.undo()) return;
    this.chosen = null;
    this.advice = null;
    this.stage.clearMarks();
    if (!this.definition.engine.stuck(this.session.state)) this.stuckSeen = false;
    this.save();
    this.refreshChrome();
    void this.redraw();
  }

  /** G12: the best move first, then on through every other, round and round. */
  private hint(): void {
    if (this.locked) return;
    this.catchUp();
    this.choose(null);
    this.advice ??= { list: this.suggestions(), next: 0 };
    const { list } = this.advice;
    if (list.length === 0) {
      this.context.ui.toast('No helpful move that I can see. You could undo a few moves and try another way.');
      return;
    }
    const again = this.advice.next >= list.length;
    if (again) this.advice.next = 0;
    const hint = list[this.advice.next++]!;
    this.stage.showHint(hint.cards, hint.to, hint.also);
    const round = !again ? '' : list.length === 1 ? 'That’s the only one.' : 'That’s all of them. Here is the first again.';
    this.context.ui.toast([round, hint.text, hint.why].filter(Boolean).join(' '));
  }

  private suggestions(): Hint[] {
    const { engine } = this.definition;
    const { state } = this.session;
    const best = engine.hint(state);
    const list = engine.hints?.(state) ?? (best ? [best] : []);
    // An engine that sees no way forward says so and names no card. There's still something to try, so show it.
    const [first, second, ...rest] = list;
    if (best && first && !first.move && second) {
      return [{ ...second, text: `I can’t see a sure way from here, but you could try this. ${second.text}` }, ...rest];
    }
    // Stuck, but there may still be moves to look at.
    if (best || list.length === 0) return list;
    return [{ cards: [], text: 'No helpful move that I can see. Press Hint again to see each move you could make.' }, ...list];
  }

  private async finish(): Promise<void> {
    const moves = this.definition.engine.finish(this.session.state);
    if (this.locked || !moves) return;
    this.busy = true;
    this.refreshChrome();
    // Each card sets off before the last has landed, so that the end doesn't drag.
    const gap = Math.max(40, this.stage.moveMs * 0.45);
    for (const move of moves) {
      if (this.gone) return;
      // Finish already names every card.
      this.play(move, false);
      await wait(gap);
    }
  }

  private async restart(ask: boolean): Promise<void> {
    if (this.locked) return;
    if (ask && this.session.moveCount > 0) {
      const answer = await this.context.ui.ask({
        title: 'Start this deal again?',
        message: 'The cards go back to where they were at the beginning.',
        buttons: [
          { id: 'restart', label: 'Start again', primary: true },
          { id: 'keep', label: 'Keep playing' },
        ],
      });
      if (answer !== 'restart' || this.locked || this.gone) return;
    }
    const { seed, options } = this.context.game;
    this.session.restart(seed, options);
    this.chosen = null;
    this.advice = null;
    this.stuckSeen = false;
    this.deckSeen = false;
    this.stage.clearMarks();
    this.context.restarted();
    this.save();
    this.refreshChrome();
    void this.redraw();
  }

  // ---------- a lost game, and the end ----------

  /** G13: after every move, without being asked. */
  private lookForTrouble(): void {
    if (this.locked || this.noticeOpen) return;
    const { engine } = this.definition;
    const stuck = engine.stuck(this.session.state);
    if (stuck) {
      // Seen already and only wandering since: don't nag after every move.
      if (!this.stuckSeen) this.sayStuck();
      return;
    }
    this.stuckSeen = false;
    if (!this.deckSeen && engine.rightThrough?.(this.session.since(TURN))) this.sayRightThrough();
  }

  private async notice<T extends string>(dialog: AskOptions<T>): Promise<T | null> {
    this.noticeOpen = true;
    const answer = await this.context.ui.ask(dialog);
    this.noticeOpen = false;
    return answer;
  }

  /** G9: say so once, kindly, and leave the rest to the player. */
  private sayStuck(): void {
    const own = this.definition.stuckNotice?.(this.session.state);
    void this.notice({
      title: own?.title ?? 'No helpful moves left',
      message: own?.message ?? 'I can’t see a move that would help from here. You could undo a little and try another way, or carry on looking.',
      buttons: [
        { id: 'undo', label: 'Undo', primary: true },
        { id: 'restart', label: 'Restart this deal' },
        { id: 'new', label: 'New deal' },
        { id: 'home', label: 'Home', icon: 'home' },
        { id: 'look', label: 'Keep looking' },
      ],
    }).then((answer) => {
      if (this.gone) return;
      if (answer === 'home') this.giveUp();
      else if (answer === 'undo') this.undo();
      else if (answer === 'restart') void this.restart(false);
      else if (answer === 'new') this.context.dealAgain();
      else {
        // Only now: if the app is closed with the notice showing, it should show again.
        this.stuckSeen = true;
        this.save();
      }
    });
  }

  /** G13: the gentler notice. There is still a move, so leaving now is not the game's natural end. */
  private sayRightThrough(): void {
    void this.notice({
      title: 'Right through the deck',
      message: 'You’ve been right through the deck without playing a card. There is still a move to find.',
      buttons: [
        { id: 'show', label: 'Show me', primary: true },
        { id: 'undo', label: 'Undo' },
        { id: 'new', label: 'New deal' },
        { id: 'home', label: 'Home', icon: 'home' },
        { id: 'look', label: 'Keep looking' },
      ],
    }).then((answer) => {
      if (this.gone) return;
      if (answer === 'new') return this.context.dealAgain();
      this.deckSeen = true;
      this.save();
      // The game isn't lost: it waits to be carried on with, as after the Home button in the bar.
      if (answer === 'home') return this.context.goHome?.();
      if (answer === 'undo') this.undo();
      else if (answer === 'show') {
        this.advice = null;
        this.hint();
      }
    });
  }

  /** G13: Home from the "no moves left" notice finishes the lost game, as New deal does. */
  private giveUp(): void {
    const report = this.leave();
    this.over = true;
    this.refreshChrome();
    this.context.goHome?.(report);
  }

  private report(ending: EndReport['ending']): EndReport {
    const moves = this.session.moveList;
    const own = this.definition.result?.(this.session.state, moves);
    return {
      ending,
      moves: moves.length,
      measures: own?.measures,
      highlights: own?.highlights,
      summary: own?.summary ?? [movesText(moves.length)],
    };
  }

  /** `shown` resolves when the last cards have arrived. */
  private async end(shown: Promise<void>): Promise<void> {
    this.over = true;
    this.refreshChrome();
    // Recorded before the flourish, so that closing the app during it loses nothing.
    const won = this.definition.engine.outcome(this.session.state)?.won ?? false;
    const flourish = shown.then(() => (won && !this.gone ? this.stage.celebrate() : undefined));
    this.context.finish(this.report(won ? 'won' : 'natural'), flourish);
    await flourish;
  }

  // ---------- the shell's side ----------

  private save(): void {
    this.context.save(this.snapshot());
  }

  private refreshChrome(): void {
    if (this.gone) return;
    const { chrome } = this.context;
    const { engine, status } = this.definition;
    const { state, moveCount } = this.session;
    chrome.setStatus([movesText(moveCount), status?.(state)].filter(Boolean).join(' · '));
    const canFinish = !this.locked && engine.finish(state) !== null;
    chrome.setActions([
      ...(canFinish ? [{ id: 'finish', label: 'Finish', icon: 'finish' as const, primary: true, onPress: () => void this.finish() }] : []),
      { id: 'undo', label: 'Undo', icon: 'undo', disabled: this.locked || !this.session.canUndo, onPress: () => this.undo() },
      { id: 'hint', label: 'Hint', icon: 'hint', disabled: this.locked, onPress: () => this.hint() },
    ]);
    chrome.setMenuItems([
      { id: 'restart', label: 'Restart this deal', icon: 'restart', disabled: this.locked || moveCount === 0, onPress: () => void this.restart(true) },
    ]);
  }

  snapshot() {
    const extra: Extra = {
      touched: this.session.touched,
      stuckSeen: this.stuckSeen,
      automatic: this.session.automatic,
      deckSeen: this.deckSeen,
    };
    return { moves: this.session.moveList, state: this.session.state, extra };
  }

  leave(): EndReport | null {
    if (!this.session.touched) return null;
    return this.report(this.definition.engine.stuck(this.session.state) ? 'natural' : 'early');
  }

  unmount(): void {
    this.gone = true;
    this.stage.dispose();
  }
}
