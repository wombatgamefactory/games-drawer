// Sudoku on the green table: the board, the number pad and the line that says what to do. The rules are
// in engine/; this decides only what a touch means.
//
// Both ways of entering work at once. A tap on a square chooses it, and a number then goes in it. A tap
// on a number when no square is waiting for one holds that number, and each square tapped gets it.
import type { EndReport, GameContext, GameModule, GameProgress, MountedGame } from '../../contracts/game';
import type { GameOptions, Move } from '../../engine/engine';
import { SolitaireSession } from '../../solitaire/session';
import { button } from '../../ui/components';
import { el, wait } from '../../ui/dom';
import { advise } from './engine/hint';
import type { Advice } from './engine/hint';
import { bit, boxOf, digitsOf, PEERS, solve } from './engine/logic';
import { choosePuzzle } from './engine/puzzles';
import { cellName, clashes, sudokuEngine, valuesOf } from './engine/sudoku';
import type { SudokuState } from './engine/sudoku';
import { manifest } from './manifest';
import './sudoku.css';

interface Extra {
  /** Something has been entered, so the game is worth recording. */
  touched: boolean;
  notesOn: boolean;
}

const HINT_DOES = { fix: 'Remove it', place: 'Fill it in', rule: 'Rule out' } as const;
const CELLS = Array.from({ length: 81 }, (_, cell) => cell);
const NUMBERS = [1, 2, 3, 4, 5, 6, 7, 8, 9];

class SudokuGame implements MountedGame<SudokuState> {
  private readonly session: SolitaireSession<SudokuState>;
  private readonly board: HTMLElement;
  private readonly cells: HTMLButtonElement[] = [];
  private readonly pad: HTMLButtonElement[] = [];
  private readonly say: HTMLElement;
  private readonly notesButton: HTMLButtonElement;
  private readonly root: HTMLElement;
  private answer: number[] = [];
  private chosen: number | null = null;
  /** The number held, to go in each square tapped; 0 for none. */
  private held = 0;
  private notesOn = false;
  private checking: boolean;
  private touched = false;
  private hint: Advice | null = null;
  /** A word about what has just happened, until the next touch. */
  private told = '';
  private ready = false;
  private over = false;
  private gone = false;

  constructor(private readonly context: GameContext<SudokuState>) {
    const { seed, options, resume } = context.game;
    const extra = resume?.extra as Extra | undefined;
    this.checking = options.check !== 'off';
    this.session = resume
      ? SolitaireSession.resume(sudokuEngine, seed, options, { moves: resume.moves, state: resume.state, touched: true })
      : SolitaireSession.start(sudokuEngine, seed, options);
    this.touched = extra?.touched ?? (resume?.moves.length ?? 0) > 1;
    this.notesOn = extra?.notesOn ?? false;

    this.board = el('div', { class: 'sudoku-board', role: 'group', 'aria-label': 'Sudoku board' });
    for (let box = 0; box < 9; box++) {
      const holder = el('div', { class: 'sudoku-box' });
      for (const cell of CELLS.filter((c) => boxOf(c) === box)) {
        const square = el('button', { type: 'button', class: 'sudoku-cell', 'data-cell': cellName(cell), on: { click: () => this.tapCell(cell) } });
        this.cells[cell] = square;
        holder.append(square);
      }
      this.board.append(holder);
    }
    for (const digit of NUMBERS) {
      this.pad[digit] = el(
        'button',
        { type: 'button', class: 'sudoku-number', 'data-digit': digit, on: { click: () => this.tapNumber(digit) } },
        el('span', { class: 'sudoku-number-figure', text: String(digit) }),
        el('span', { class: 'sudoku-number-left' }),
      );
    }
    this.say = el('p', { class: 'sudoku-say', role: 'status', 'aria-live': 'polite' });
    this.notesButton = button({ label: 'Notes off', id: 'notes', onPress: () => this.toggleNotes() });
    this.root = el(
      'div',
      { class: 'sudoku' },
      el(
        'div',
        { class: 'sudoku-layout' },
        this.board,
        el(
          'div',
          { class: 'sudoku-side' },
          this.say,
          el('div', { class: 'sudoku-pad', role: 'group', 'aria-label': 'Numbers' }, ...this.pad.slice(1)),
          el(
            'div',
            { class: 'sudoku-tools' },
            this.notesButton,
            button({ label: 'Erase', icon: 'close', id: 'erase', onPress: () => this.erase() }),
            button({ label: 'Fill notes', icon: 'add', id: 'fill', onPress: () => this.fillNotes() }),
          ),
        ),
      ),
    );
    context.root.append(this.root);
    context.chrome.setStatus(`${manifest.settingLabel(context.game.settingKey)} puzzle`);

    if (resume) this.begin();
    else void this.pick();
  }

  /** A new game: see that this puzzle hasn't been had before, then begin. */
  private async pick(): Promise<void> {
    const { storage } = this.context.platform;
    const { level } = this.session.state;
    const key = `sudoku.${level}`;
    const had = await storage.get<number[]>('deals', key).catch(() => undefined);
    if (this.gone) return;
    const choice = choosePuzzle(level, this.context.game.seed, had ?? []);
    // Always written down as a move, so that the clock runs from the moment the puzzle is there.
    this.session.play(`puzzle:${choice.number}`);
    void storage.put('deals', key, choice.had).catch(() => undefined);
    this.begin();
  }

  private begin(): void {
    this.answer = solve(valuesOf(this.session.state.givens)).values;
    this.ready = true;
    this.root.dataset.ready = 'true';
    this.root.dataset.puzzle = String(this.session.state.puzzle);
    this.save();
    this.draw();
    // Finished but never recorded: the app was closed at that very moment.
    if (sudokuEngine.outcome(this.session.state)) this.end();
  }

  // ---------- what a touch means ----------

  private get locked(): boolean {
    return !this.ready || this.over;
  }

  /** May a tap on another number replace what is here? Not a clue, nor a number known to be right. */
  private replaceable(cell: number): boolean {
    const { givens, cells } = this.session.state;
    if (givens[cell] !== '0') return false;
    return cells[cell] === '0' || !this.checking || Number(cells[cell]) !== this.answer[cell];
  }

  private tapCell(cell: number): void {
    if (this.locked) return;
    this.told = '';
    const value = Number(this.session.state.cells[cell]);
    const digit = this.held;
    if (!digit) {
      this.chosen = this.chosen === cell ? null : cell;
      return this.draw();
    }
    this.chosen = cell;
    if (value === 0) return this.notesOn ? this.play(`${cellName(cell)}~${digit}`) : this.place(cell, digit);
    // Tapping the held number again takes it out, if it isn't known to be right.
    if (value === digit && this.replaceable(cell)) return this.play(`${cellName(cell)}-`);
    if (value !== digit && this.replaceable(cell) && !this.notesOn) return this.place(cell, digit);
    // A square that stays as it is: look at it instead.
    if (value !== digit) this.held = 0;
    this.draw();
  }

  private tapNumber(digit: number): void {
    if (this.locked) return;
    this.told = '';
    const cell = this.chosen;
    if (!this.held && cell !== null && this.session.state.givens[cell] === '0') {
      const value = Number(this.session.state.cells[cell]);
      if (this.notesOn && value === 0) return this.play(`${cellName(cell)}~${digit}`);
      if (!this.notesOn && value !== digit && this.replaceable(cell)) return this.place(cell, digit);
    }
    this.held = this.held === digit ? 0 : digit;
    this.chosen = null;
    this.draw();
  }

  private place(cell: number, digit: number): void {
    const wrong = this.checking && this.answer[cell] !== digit;
    this.play(`${cellName(cell)}${wrong ? '?' : '='}${digit}`);
  }

  private erase(): void {
    if (this.locked) return;
    if (this.chosen === null) return this.context.ui.toast('Tap the square to clear first, then Erase.');
    this.play(`${cellName(this.chosen)}-`);
  }

  private fillNotes(): void {
    if (!this.locked) this.play('fill');
  }

  private toggleNotes(): void {
    if (this.locked) return;
    this.notesOn = !this.notesOn;
    this.save();
    this.draw();
  }

  private pressHint(): void {
    if (this.locked) return;
    const advice = this.hint;
    if (!advice) {
      this.hint = advise(this.session.state);
      this.held = 0;
      this.chosen = null;
      return this.draw();
    }
    this.chosen = advice.kind === 'rule' ? null : advice.focus[0]!;
    this.play(advice.move);
    if (advice.kind === 'rule') {
      this.told = 'Ruled out. The notes show what those squares can still be.';
      this.draw();
    }
  }

  // ---------- moves ----------

  private play(move: Move): void {
    const played = this.session.play(move);
    if (!played.ok) {
      this.context.ui.toast(played.reason, { tone: 'refuse' });
      return this.draw();
    }
    this.hint = null;
    this.told = '';
    this.touched = true;
    // All nine of the held number are in place: nothing more to do with it.
    if (this.held && this.leftOf(this.held) === 0) this.held = 0;
    this.save();
    this.draw();
    if (sudokuEngine.outcome(this.session.state)) this.end();
  }

  private undo(): void {
    // The first move only says which puzzle this is.
    if (this.locked || this.session.moveCount <= 1 || !this.session.undo()) return;
    this.hint = null;
    this.told = '';
    this.save();
    this.draw();
  }

  private async askToRestart(): Promise<void> {
    if (this.locked) return;
    const answer = await this.context.ui.ask({
      title: 'Start this puzzle again?',
      message: 'Your numbers and notes will be cleared.',
      buttons: [
        { id: 'restart', label: 'Start again', primary: true },
        { id: 'keep', label: 'Keep playing' },
      ],
    });
    if (answer !== 'restart' || this.locked || this.gone) return;
    const { puzzle } = this.session.state;
    this.session.restart(this.context.game.seed, this.context.game.options);
    this.session.play(`puzzle:${puzzle}`);
    this.chosen = null;
    this.held = 0;
    this.hint = null;
    this.told = '';
    this.context.restarted();
    this.save();
    this.draw();
  }

  private get movesMade(): number {
    return Math.max(0, this.session.moveCount - 1);
  }

  private end(): void {
    if (this.over) return;
    this.over = true;
    this.chosen = null;
    this.held = 0;
    this.hint = null;
    this.draw();
    this.board.classList.add('is-solved');
    this.context.finish(
      { ending: 'won', moves: this.movesMade, summary: [`${manifest.settingLabel(this.context.game.settingKey)} puzzle solved`] },
      wait(this.context.platform.reducedMotion() ? 200 : 1500),
    );
  }

  // ---------- drawing ----------

  private leftOf(digit: number): number {
    const { cells } = this.session.state;
    // With checking on, a number in the wrong place doesn't count as placed.
    const placed = CELLS.filter((c) => cells[c] === String(digit) && (!this.checking || this.answer[c] === digit)).length;
    return Math.max(0, 9 - placed);
  }

  private draw(): void {
    const { state } = this.session;
    const { hint, chosen } = this;
    const matching = hint ? 0 : this.held || (chosen === null ? 0 : Number(state.cells[chosen]));
    const clashing = new Set(clashes(state.cells));
    const lit = new Set(hint ? hint.area : chosen === null ? [] : PEERS[chosen]!);

    for (const cell of CELLS) {
      const square = this.cells[cell]!;
      const value = Number(state.cells[cell]);
      const given = state.givens[cell] !== '0';
      const wrong = this.checking && !given && value !== 0 && value !== this.answer[cell];
      const clash = !this.checking && clashing.has(cell);
      const struck = hint?.strike.find((s) => s.cell === cell)?.mask ?? 0;
      const shown = hint?.show.find((s) => s.cell === cell)?.mask;
      const notes = value ? 0 : struck ? (state.notes[cell] ?? 0) | struck : (shown ?? state.notes[cell] ?? 0);
      const marks: Record<string, boolean> = {
        'is-given': given,
        'is-entered': !given && value !== 0,
        'is-lit': lit.has(cell),
        'is-chosen': chosen === cell,
        'is-match': value !== 0 && value === matching,
        'is-wrong': wrong,
        'is-clash': clash,
        'is-focus': !!hint?.focus.includes(cell),
        'is-because': !!hint?.because.includes(cell),
        'is-struck': struck !== 0,
      };
      for (const [name, on] of Object.entries(marks)) square.classList.toggle(name, on);
      if (value) square.replaceChildren(el('span', { class: 'sudoku-figure', text: String(value) }));
      else if (notes) {
        square.replaceChildren(
          el(
            'span',
            { class: 'sudoku-notes' },
            ...NUMBERS.map((d) =>
              el('span', {
                class: notes & bit(d) ? (struck & bit(d) ? 'is-out' : d === matching ? 'is-match' : '') : 'is-none',
                text: notes & bit(d) ? String(d) : '',
              }),
            ),
          ),
        );
      } else square.replaceChildren();
      const what = value ? `${value}${given ? ', given' : ''}${wrong ? ', wrong' : clash ? ', clashes' : ''}` : notes ? `notes ${digitsOf(notes).join(' ')}` : 'empty';
      square.setAttribute('aria-label', `Row ${Math.floor(cell / 9) + 1}, column ${(cell % 9) + 1}: ${what}`);
      square.setAttribute('aria-pressed', String(chosen === cell));
    }

    for (const digit of NUMBERS) {
      const key = this.pad[digit]!;
      const left = this.leftOf(digit);
      key.classList.toggle('is-held', this.held === digit);
      key.classList.toggle('is-done', left === 0);
      key.setAttribute('aria-pressed', String(this.held === digit));
      key.setAttribute('aria-label', `${digit}, ${left === 0 ? 'all placed' : `${left} still to place`}`);
      key.lastElementChild!.textContent = left === 0 ? 'done' : `${left} left`;
    }

    this.notesButton.querySelector('.btn-label')!.textContent = this.notesOn ? 'Notes on' : 'Notes off';
    this.notesButton.classList.toggle('is-on', this.notesOn);
    this.notesButton.setAttribute('aria-pressed', String(this.notesOn));
    this.root.classList.toggle('is-noting', this.notesOn);

    this.say.textContent = this.words();
    this.say.classList.toggle('is-hint', !!hint);
    this.refreshChrome();
  }

  /** The line that answers "what do I do now?". */
  private words(): string {
    const { state } = this.session;
    const { chosen, held, hint } = this;
    if (this.over) return 'Solved. Nicely done.';
    if (hint) return hint.text;
    if (this.told) return this.told;
    if (chosen !== null && state.cells[chosen] !== '0' && state.givens[chosen] === '0') {
      const value = Number(state.cells[chosen]);
      if (this.checking && value !== this.answer[chosen]) return `That ${value} doesn’t belong there. Undo or Erase takes it back.`;
      if (!this.checking && clashes(state.cells).includes(chosen)) return `There’s another ${value} in the same row, column or box.`;
    }
    if (!state.cells.includes('0')) return 'Every square is filled, but something isn’t right yet. Look for the marked numbers.';
    if (held) {
      if (this.leftOf(held) === 0) return `All nine ${held}s are in. Tap another number, or a square.`;
      return this.notesOn
        ? `Noting ${held}s: tap empty squares. Tap ${held} again to stop.`
        : `Placing ${held}s: tap each square one goes in. Tap ${held} again to stop.`;
    }
    if (chosen !== null && state.givens[chosen] === '0') {
      if (state.cells[chosen] === '0') return this.notesOn ? 'Tap numbers to note them in this square.' : 'Now tap a number to put it in this square.';
      return this.replaceable(chosen) ? 'Tap another number to change it, or Erase.' : 'Tap another square, or a number.';
    }
    return 'Tap a square and then a number, or a number and then squares.';
  }

  private refreshChrome(): void {
    const { chrome } = this.context;
    const idle = this.locked;
    chrome.setActions([
      { id: 'undo', label: 'Undo', icon: 'undo', disabled: idle || this.session.moveCount <= 1, onPress: () => this.undo() },
      { id: 'hint', label: this.hint ? HINT_DOES[this.hint.kind] : 'Hint', icon: this.hint ? 'finish' : 'hint', disabled: idle, onPress: () => this.pressHint() },
    ]);
    chrome.setMenuItems([{ id: 'restart', label: 'Start this puzzle again', icon: 'restart', disabled: idle, onPress: () => void this.askToRestart() }]);
  }

  // ---------- what the shell asks ----------

  private save(): void {
    if (!this.over) this.context.save(this.snapshot());
  }

  snapshot(): GameProgress<SudokuState> {
    const extra: Extra = { touched: this.touched, notesOn: this.notesOn };
    return { moves: this.session.moveList, state: this.session.state, extra };
  }

  leave(): EndReport | null {
    if (!this.ready || !this.touched) return null;
    return { ending: 'early', moves: this.movesMade };
  }

  optionsChanged(options: GameOptions): void {
    this.checking = options.check !== 'off';
    this.hint = null;
    if (this.ready) this.draw();
  }

  unmount(): void {
    this.gone = true;
  }
}

export const game: GameModule<SudokuState> = {
  manifest,
  engine: sudokuEngine,
  mount: (context) => new SudokuGame(context),
};
