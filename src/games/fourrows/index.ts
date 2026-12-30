// The Four Rows table: the computer's sheet small at the top, the dice and what to do in the middle, the
// player's sheet large below. The rules are in engine/; this file holds none of them.
import './fourrows.css';
import type { GameContext, GameModule, MountedGame } from '../../contracts/game';
import { createDie, dieSvg, markSvg, throwDice, tumbleMs } from '../../dice/die';
import type { DieColour, Throw } from '../../dice/die';
import type { Move } from '../../engine/engine';
import { rngFor } from '../../engine/rng';
import { TableMatch } from '../../table/match';
import { button } from '../../ui/components';
import { el } from '../../ui/dom';
import { chooseMove, hintFor } from './engine/ai';
import type { Hint, Level, Take } from './engine/ai';
import {
  colourOptions, colourSums, fourrowsEngine, scoreOf, whiteOptions, whiteSum, winnerOf,
} from './engine/fourrows';
import type { FourRowsState, Happening, Seat } from './engine/fourrows';
import {
  COLOUR_NAMES, COLOURS, crossed, crossesIn, lastNumber, MAX_MISSES, MISS_COST, numbersOf, rowPoints, scoreOfSheet, whyNot,
} from './engine/sheet';
import type { Colour, Sheet } from './engine/sheet';
import { viewFor } from './engine/view';
import { manifest } from './manifest';

/** How long there is to take back a tap before play moves on. */
const MOMENT_MS = { relaxed: 4500, normal: 3000, quick: 1500 } as const;

const DICE: readonly DieColour[] = ['white', 'white', 'red', 'yellow', 'green', 'blue'];

const LOCK_SHUT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 11V8a5 5 0 0 1 10 0v3" fill="none" stroke="currentColor" stroke-width="2.4"/><rect x="5" y="10.5" width="14" height="10.5" rx="2.5" fill="currentColor"/></svg>';
const LOCK_OPEN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 11V8a5 5 0 0 1 9.6-2" fill="none" stroke="currentColor" stroke-width="2.4"/><rect x="5" y="10.5" width="14" height="10.5" rx="2.5" fill="none" stroke="currentColor" stroke-width="2"/></svg>';

const who = (seat: Seat): string => (seat === 'player' ? 'You' : 'The computer');

/** One happening as a sentence. */
function told(event: Happening): string {
  switch (event.kind) {
    case 'cross':
      return `${who(event.seat)} crossed off ${COLOUR_NAMES[event.colour]} ${event.number}.`;
    case 'pass':
      if (event.stuck) return event.seat === 'player' ? `Step ${event.step} passed: you had nothing to cross off.` : 'The computer had nothing to cross off.';
      return `${who(event.seat)} left ${event.step === 1 ? 'the white dice' : 'the coloured dice'}.`;
    case 'miss':
      return `A miss for ${event.seat === 'player' ? 'you' : 'the computer'}: ${MISS_COST} points off.`;
    default:
      return `${COLOUR_NAMES[event.colour]} is closed to you both.`;
  }
}

interface SheetView {
  element: HTMLElement;
  cells: Map<string, HTMLElement>;
  draw(sheet: Sheet, closed: readonly Colour[]): void;
}

/** A sheet on the table. With `press` its numbers can be tapped. */
function createSheet(name: string, press?: (colour: Colour, number: number) => void): SheetView {
  const cells = new Map<string, HTMLElement>();
  const scores = new Map<Colour, HTMLElement>();
  const locks = new Map<Colour, HTMLElement>();
  const rows = COLOURS.map((colour) => {
    const numbers = numbersOf(colour).map((number) => {
      const props = { class: 'fr-cell', 'data-cell': `${colour}-${number}` };
      const cell = press
        ? el('button', { ...props, type: 'button', on: { click: () => press(colour, number) } }, el('span', { class: 'fr-number', text: String(number) }))
        : el('span', props, el('span', { class: 'fr-number', text: String(number) }));
      cells.set(`${colour}-${number}`, cell);
      return cell;
    });
    const lock = el('span', { class: 'fr-lock' });
    const score = el('span', { class: 'fr-score' });
    locks.set(colour, lock);
    scores.set(colour, score);
    return el(
      'div',
      { class: `fr-row fr-${colour}`, 'data-row': colour },
      el('span', { class: 'fr-mark', role: 'img', 'aria-label': `${COLOUR_NAMES[colour]} row`, html: markSvg(colour) }),
      ...numbers,
      lock,
      score,
    );
  });
  const misses = Array.from({ length: MAX_MISSES }, () => el('span', { class: 'fr-miss' }));
  const sum = el('span', { class: 'fr-sum' });
  const total = el('strong', { class: 'fr-total' });
  const element = el(
    'section',
    { class: `fr-sheet ${press ? 'is-mine' : 'is-theirs'}`, 'aria-label': `${name} sheet` },
    el('div', { class: 'fr-title' }, el('span', { class: 'fr-name', text: name }), el('span', { class: 'fr-misses' }, el('span', { text: 'Misses' }), ...misses), sum, total),
    ...rows,
  );
  return {
    element,
    cells,
    draw(sheet, closed) {
      for (const colour of COLOURS) {
        const taken = sheet.rows[colour];
        const reached = numbersOf(colour).indexOf(taken.at(-1) ?? -1);
        for (const [place, number] of numbersOf(colour).entries()) {
          const cell = cells.get(`${colour}-${number}`)!;
          const on = taken.includes(number);
          cell.classList.toggle('is-crossed', on);
          cell.classList.toggle('is-passed', !on && (place < reached || closed.includes(colour)));
          const state = on ? 'crossed off' : place < reached || closed.includes(colour) ? 'gone' : 'open';
          cell.setAttribute('aria-label', `${COLOUR_NAMES[colour]} ${number}, ${state}`);
        }
        const lock = locks.get(colour)!;
        const mine = sheet.locks.includes(colour);
        const shut = closed.includes(colour);
        lock.innerHTML = shut ? LOCK_SHUT : LOCK_OPEN;
        lock.classList.toggle('is-crossed', mine);
        lock.classList.toggle('is-shut', shut);
        lock.setAttribute('role', 'img');
        lock.setAttribute('aria-label', mine ? 'Lock won' : shut ? 'Row closed' : 'Lock');
        const crosses = crossesIn(sheet, colour);
        scores.get(colour)!.replaceChildren(
          el('b', { text: String(rowPoints(sheet, colour)) }),
          el('small', { text: shut ? 'closed' : `${crosses} ${crosses === 1 ? 'cross' : 'crosses'}` }),
        );
        element.querySelector(`[data-row="${colour}"]`)!.classList.toggle('is-closed', shut);
      }
      misses.forEach((box, i) => box.classList.toggle('is-crossed', i < sheet.misses));
      misses[0]!.parentElement!.setAttribute('aria-label', `Misses: ${sheet.misses} of ${MAX_MISSES}`);
      const points = COLOURS.map((colour) => rowPoints(sheet, colour)).join(' + ');
      sum.textContent = sheet.misses > 0 ? `${points} − ${sheet.misses * MISS_COST}` : points;
      total.textContent = `= ${scoreOfSheet(sheet)}`;
    },
  };
}

function mount(context: GameContext<FourRowsState>): MountedGame<FourRowsState> {
  const root = context.root;
  root.classList.add('fourrows');
  const { seed, options, previous } = context.game;
  const level = (options.level ?? 'medium') as Level;
  let closed = false;
  let hint: Hint | null = null;
  let tumbling: Throw | null = null;
  let swallow = false;
  /** A tap not yet acted on: it can still be taken back. */
  let trying: { move: Move; take: Take | null } | null = null;
  let timer = 0;

  // D3: the loser of the last game throws first. A replay needs this to be a move.
  const opening: Move | null = previous ? (previous.ending === 'won' ? 'first:computer' : 'first:player') : null;

  const theirs = createSheet('Computer');
  const mine = createSheet('You', (colour, number) => tapNumber(colour, number));

  const dice = DICE.map((colour) => createDie({ colour }));
  dice.forEach((die, i) => (die.element.dataset.id = i < 2 ? `die-white-${i + 1}` : `die-${DICE[i]}`));
  const tray = el('div', { class: 'fr-dice' }, ...dice.map((die) => die.element));
  const step = el('strong', { class: 'fr-step' });
  const words = el('span', { class: 'fr-words' });
  const prompt = el('div', { class: 'prompt', role: 'status', 'aria-live': 'polite' }, step, words);
  const sums = el('div', { class: 'fr-sums' });
  const said = el('p', { class: 'fr-said', role: 'status', 'aria-live': 'polite' });
  const actions = el('div', { class: 'fr-actions' });
  const middle = el('div', { class: 'fr-middle' }, prompt, tray, sums, said);
  root.append(theirs.element, middle, mine.element, actions);

  const match: TableMatch<FourRowsState> = new TableMatch<FourRowsState>({
    engine: fourrowsEngine,
    context,
    next(state) {
      if (opening && !state.opened && state.throwNo === 0) return { choose: () => opening, pause: 0 };
      const computer = () => chooseMove(viewFor(state, 'computer'), level, rngFor(seed, 'ai', state.throwNo, state.phase));
      if (state.phase === 'throw') return state.turn === 'computer' ? { choose: () => 'throw', pause: 'read' } : 'player';
      if (state.phase === 'white') {
        // R11: the computer chooses first, unseen, so that the player never waits for it.
        if (state.pending.computer === undefined) return { choose: computer, pause: 0 };
        if (whiteOptions(state.sheets.player, state.closed, state.dice).length === 0) return { choose: () => 'p:pass', pause: 'read' };
        return 'player';
      }
      if (state.turn === 'computer') return { choose: computer, pause: 'read' };
      // R12: a step with nothing to cross off passes by itself.
      return colourOptions(state.sheets.player, state.closed, state.dice).length === 0 ? { choose: () => 'c:pass', pause: 'read' } : 'player';
    },
    async show(state, { move, before, pacer }) {
      root.dataset.ready = 'false';
      hint = null;
      forget();
      if (move === 'throw') {
        render(state, true);
        const thrown = dice.flatMap((die, i) => (valueOf(state, i) > 0 ? [{ die, value: valueOf(state, i) }] : []));
        tumbling = throwDice(thrown, tumbleMs(context.settings.get('speed'), context.platform.reducedMotion()));
        sums.classList.add('is-waiting');
        await tumbling.done;
        sums.classList.remove('is-waiting');
        tumbling = null;
        if (closed) return;
      }
      render(state, true);
      if (move !== null && before) announce(move === 'throw' ? [] : state.events.slice(before.events.length));
      if (state.phase === 'over' && move !== null) await pacer.wait('read');
    },
    waiting(state) {
      render(state);
      root.dataset.ready = 'true';
    },
    report(state) {
      const you = scoreOf(state, 'player');
      const computer = scoreOf(state, 'computer');
      const won = winnerOf(state) === 'player';
      const over = state.phase === 'over';
      const locks = state.sheets.player.locks;
      const summary = [`${you} to ${computer}`];
      if (over) summary.push(you === computer ? 'A tie, so you win it' : `${won ? 'You' : 'The computer'} won by ${Math.abs(you - computer)}`);
      if (locks.length > 0) summary.push(`You closed ${locks.map((colour) => COLOUR_NAMES[colour]).join(' and ')}`);
      return {
        measures: over ? { ...(won ? { score: you } : {}), top: you } : {},
        highlights: { you, computer, closed: locks.length },
        summary,
      };
    },
  });

  // ---------- touches ----------

  /** Forget a tap not yet acted on. */
  function forget(): void {
    window.clearTimeout(timer);
    trying = null;
  }

  function takeBack(): void {
    forget();
    render(match.state);
  }

  function carryOn(): void {
    if (!trying) return;
    const { move } = trying;
    forget();
    match.play(move);
  }

  function attempt(move: Move, take: Take | null): void {
    forget();
    hint = null;
    trying = { move, take };
    timer = window.setTimeout(carryOn, MOMENT_MS[context.settings.get('speed')]);
    render(match.state);
  }

  function refuse(reason: string): void {
    context.ui.toast(reason, { tone: 'refuse' });
  }

  function tapNumber(colour: Colour, number: number): void {
    if (swallow) return;
    const state = match.state;
    const sheet = state.sheets.player;
    if (trying?.take?.colour === colour && trying.take.number === number) return takeBack();
    const reason = whyNot(sheet, state.closed, colour, number);
    if (reason) return refuse(reason);
    if (state.phase === 'throw') return refuse(state.turn === 'player' ? 'Throw the dice first.' : 'Wait for the computer to throw.');
    if (!match.awaitingPlayer) return refuse('Wait for your turn.');
    if (state.phase === 'white') {
      const sum = whiteSum(state.dice);
      if (number !== sum) return refuse(`The white dice make ${sum}, not ${number}.`);
      attempt(`p:${colour}`, { colour, number });
    } else {
      if (!colourSums(state.dice, state.closed).some((s) => s.colour === colour && s.number === number)) {
        return refuse(`No white die and the ${COLOUR_NAMES[colour].toLowerCase()} die make ${number}.`);
      }
      attempt(`c:${colour}:${number}`, { colour, number });
    }
  }

  function leaveIt(): void {
    if (swallow || !match.awaitingPlayer) return;
    attempt(match.state.phase === 'white' ? 'p:pass' : 'c:pass', null);
  }

  function showHint(): void {
    const state = match.state;
    if (!match.awaitingPlayer || state.phase === 'throw') {
      return context.ui.toast(state.turn === 'player' && state.phase === 'throw' ? 'Throw the dice first, then ask again.' : 'Wait for your turn.');
    }
    forget();
    hint = hintFor(viewFor(state, 'player'));
    render(state);
  }

  function hurry(): void {
    swallow = false;
    if (tumbling) {
      swallow = true;
      tumbling.hurry();
      window.setTimeout(() => (swallow = false), 350);
    } else if (!match.awaitingPlayer) match.pacer.hurry();
  }

  function announce(events: Happening[]): void {
    const loud = events.filter((event) => event.kind === 'miss' || event.kind === 'close' || (event.kind === 'pass' && event.stuck && event.seat === 'player'));
    if (loud.length > 0) context.ui.toast(loud.map(told).join(' '));
  }

  // ---------- drawing ----------

  const valueOf = (state: FourRowsState, i: number): number => (i < 2 ? state.dice.white[i]! : state.dice[DICE[i] as Colour]);

  function render(state: FourRowsState, busy = false): void {
    const asking = !busy && state.phase !== 'throw' && state.phase !== 'over' && match.awaitingPlayer;
    context.chrome.setStatus(`${state.throwNo > 0 ? `Throw ${state.throwNo} · ` : ''}${manifest.settingLabel(level)}`);

    const sheet = trying?.take ? crossed(state.sheets.player, trying.take.colour, trying.take.number) : state.sheets.player;
    const shut = trying?.take && trying.take.number === lastNumber(trying.take.colour) ? [...state.closed, trying.take.colour] : state.closed;
    mine.draw(sheet, shut);
    theirs.draw(state.sheets.computer, state.closed);

    // The numbers that may be crossed off now.
    const open = new Set<string>();
    if (asking && state.phase === 'white') {
      for (const colour of whiteOptions(state.sheets.player, state.closed, state.dice)) open.add(`${colour}-${whiteSum(state.dice)}`);
    } else if (asking) {
      for (const sum of colourOptions(state.sheets.player, state.closed, state.dice)) open.add(`${sum.colour}-${sum.number}`);
    }
    for (const [key, cell] of mine.cells) {
      cell.classList.toggle('is-open', open.has(key) && !cell.classList.contains('is-crossed'));
      cell.classList.toggle('is-trying', trying?.take !== null && trying !== null && key === `${trying.take!.colour}-${trying.take!.number}`);
      cell.classList.toggle('is-hint', hint?.take != null && key === `${hint.take.colour}-${hint.take.number}`);
    }
    // What the computer has just taken is picked out on its sheet.
    const fresh = new Set(
      (state.events.length > 0 ? state.events : state.earlier).flatMap((e) => (e.kind === 'cross' && e.seat === 'computer' ? [`${e.colour}-${e.number}`] : [])),
    );
    for (const [key, cell] of theirs.cells) cell.classList.toggle('is-new', fresh.has(key));
    theirs.element.classList.toggle('is-active', state.turn === 'computer' && state.phase !== 'over');
    mine.element.classList.toggle('is-active', state.turn === 'player' && state.phase !== 'over');

    for (const [i, die] of dice.entries()) {
      const gone = i >= 2 && state.closed.includes(DICE[i] as Colour);
      die.element.classList.toggle('is-gone', gone);
      if (!tumbling) die.set(gone ? 0 : valueOf(state, i));
      // The dice not in use at this step stand back.
      die.element.classList.toggle('is-idle', state.phase === 'white' && i >= 2);
    }

    drawSums(state, asking);
    drawWords(state);
    // Until something happens on this throw, the one before stays to be read.
    const fresher = state.events.length > 0;
    const telling = (fresher ? state.events : state.earlier).map(told).join(' ');
    said.textContent = !fresher && telling !== '' && state.phase !== 'throw' ? `Last throw: ${telling}` : telling;
    drawActions(state, asking);
    context.chrome.setActions([{ id: 'hint', label: 'Hint', icon: 'hint', onPress: showHint, disabled: state.phase === 'over' }]);
  }

  /** Step 1: the white sum. Step 2: the two dice behind every number. */
  function drawSums(state: FourRowsState, asking: boolean): void {
    const [a, b] = state.dice.white;
    const small = (value: number, colour: DieColour) => el('span', { class: 'fr-mini', role: 'img', 'aria-label': `${colour} ${value}`, html: dieSvg(value, colour) });
    if (state.throwNo === 0 || state.phase === 'throw' || state.phase === 'over') return sums.replaceChildren();
    if (state.phase === 'white') {
      return sums.replaceChildren(
        el('div', { class: 'fr-white' }, small(a, 'white'), el('span', { text: '+' }), small(b, 'white'), el('span', { text: '=' }), el('strong', { text: String(a + b) })),
      );
    }
    const seat = state.turn;
    const can = new Set(colourOptions(state.sheets[seat], state.closed, state.dice).map((s) => `${s.colour}-${s.number}`));
    const all = colourSums(state.dice, state.closed);
    sums.replaceChildren(
      ...COLOURS.filter((colour) => all.some((s) => s.colour === colour)).map((colour) =>
        el(
          'div',
          { class: `fr-pair fr-${colour}` },
          ...all
            .filter((s) => s.colour === colour)
            .map((s) => {
              const usable = can.has(`${colour}-${s.number}`);
              const chip = el(
                'button',
                {
                  type: 'button',
                  class: `fr-chip${usable && asking ? ' is-open' : usable ? '' : ' is-no'}`,
                  'data-sum': `${colour}-${s.white}`,
                  'aria-label': `White ${state.dice.white[s.white]} and ${COLOUR_NAMES[colour].toLowerCase()} ${state.dice[colour]} make ${s.number}`,
                  on: {
                    click: () => {
                      if (seat === 'player') tapNumber(colour, s.number);
                    },
                  },
                },
                small(state.dice.white[s.white], 'white'),
                el('span', { text: '+' }),
                small(state.dice[colour], colour),
                el('span', { text: '=' }),
                el('strong', { text: String(s.number) }),
              );
              chip.disabled = seat !== 'player';
              return chip;
            }),
        ),
      ),
    );
  }

  /** Whose throw it is, which step, and what to do. */
  function drawWords(state: FourRowsState): void {
    const yours = state.turn === 'player';
    const throwOf = yours ? 'Your throw' : 'Computer’s throw';
    let head = throwOf;
    /** More about the step, left out where there is no room. */
    let about = '';
    let text: string;
    if (state.phase === 'over') {
      const you = scoreOf(state, 'player');
      const computer = scoreOf(state, 'computer');
      head = you === computer ? 'A tie counts as yours' : winnerOf(state) === 'player' ? 'You win' : 'The computer wins';
      text = `${you} to ${computer}`;
    } else if (state.phase === 'throw') {
      text = yours ? 'Throw the dice.' : 'The computer is about to throw.';
    } else if (state.phase === 'white') {
      const sum = whiteSum(state.dice);
      head = `${throwOf} · Step 1`;
      about = ': white dice, for you both';
      text =
        whiteOptions(state.sheets.player, state.closed, state.dice).length === 0
          ? `Nothing you can cross off with ${sum}, so this step passes.`
          : `Cross off a lit ${sum} in one row, or leave it.`;
    } else {
      head = `${throwOf} · Step 2`;
      about = ': one white and one colour';
      if (!yours) text = 'This step is only for the computer.';
      else if (colourOptions(state.sheets.player, state.closed, state.dice).length === 0) text = 'Nothing you can cross off, so this step passes.';
      else text = state.threwAndCrossed ? 'Cross off one lit number, or leave it.' : `Cross off one lit number. Leaving it is a miss: ${MISS_COST} points off.`;
    }
    if (trying) {
      const { take } = trying;
      text = take
        ? `${COLOUR_NAMES[take.colour]} ${take.number} crossed off. Take it back if you didn’t mean it.`
        : state.phase === 'colour' && !state.threwAndCrossed
          ? `Leaving it: a miss, ${MISS_COST} points off.`
          : 'Leaving it.';
    } else if (hint) text = hint.text;
    step.replaceChildren(head, el('span', { class: 'fr-about', text: about }));
    words.textContent = text;
  }

  let drawn = '';
  function drawActions(state: FourRowsState, asking: boolean): void {
    const miss = state.phase === 'colour' && !state.threwAndCrossed;
    const mode = trying ? 'trying' : asking ? `asking ${miss} ${hint !== null && hint.take === null}` : state.phase === 'throw' && state.turn === 'player' ? 'throw' : 'none';
    // Only redrawn when it changes, so that a button doesn't vanish from under a finger.
    if (mode === drawn) return;
    drawn = mode;
    const make = (label: string, id: string, onPress: () => void, gold: boolean) => {
      const b = button({ label, id, look: gold ? 'primary' : 'plain', onPress: () => !swallow && onPress() });
      b.classList.add(gold ? 'fr-gold' : 'fr-cream');
      return b;
    };
    if (mode === 'throw') actions.replaceChildren(make('Throw the dice', 'throw', () => void match.play('throw'), true));
    else if (mode === 'trying') actions.replaceChildren(make('Take it back', 'take-back', takeBack, false), make('Carry on', 'carry-on', carryOn, true));
    else if (asking) {
      const leave = make(miss ? `Leave it (a miss, −${MISS_COST})` : 'Leave it', 'leave', leaveIt, false);
      leave.classList.toggle('is-hint', hint !== null && hint.take === null);
      actions.replaceChildren(leave);
    } else actions.replaceChildren();
  }

  root.addEventListener('pointerdown', hurry, true);
  render(match.state, true);
  void match.start();

  return {
    snapshot: () => match.snapshot(),
    leave: () => match.leave(),
    unmount() {
      closed = true;
      forget();
      match.stop();
      tumbling?.hurry();
      root.removeEventListener('pointerdown', hurry, true);
    },
  };
}

export const game: GameModule<FourRowsState> = { manifest, engine: fourrowsEngine, mount };
