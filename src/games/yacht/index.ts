// The Yacht table: both cards side by side, five dice and one gold button. The rules are in engine/; this
// file holds none of them.
import './yacht.css';
import type { GameContext, GameModule, MountedGame } from '../../contracts/game';
import { createDie, dieSvg, throwDice, tumbleMs } from '../../dice/die';
import type { Throw } from '../../dice/die';
import type { Move } from '../../engine/engine';
import { rngFor } from '../../engine/rng';
import { TableMatch } from '../../table/match';
import { createPrompt } from '../../table/seats';
import { button } from '../../ui/components';
import { el } from '../../ui/dom';
import { chooseMove, hintFor } from './engine/ai';
import type { Hint, Level } from './engine/ai';
import { BOX_NAMES, BOXES, UPPER_BONUS, UPPER_TARGET, upperTotal, YACHT_BONUS } from './engine/score';
import { viewFor } from './engine/view';
import { choicesFor, scoreOf, winnerOf, yachtEngine } from './engine/yacht';
import type { Seat, YachtState } from './engine/yacht';
import { manifest } from './manifest';

const SEATS: Seat[] = ['player', 'computer'];
const THROW_WORDS = ['', 'first', 'second', 'third'];
const boxName = (box: number): string => BOX_NAMES[BOXES[box]!];
const throwsLeft = (throws: number): string => (throws === 2 ? '1 throw left' : `${3 - throws} throws left`);

function mount(context: GameContext<YachtState>): MountedGame<YachtState> {
  const root = context.root;
  root.classList.add('yacht');
  const { seed, options, previous } = context.game;
  const level = (options.level ?? 'medium') as Level;
  let closed = false;
  let hint: Hint | null = null;
  let tumbling: Throw | null = null;
  /** The tap that hurried a throw is not also a tap on what lies under it. */
  let swallow = false;

  // D3: the loser of the last game goes first. A replay needs this to be a move.
  const opening: Move | null = previous ? (previous.ending === 'won' ? 'first:computer' : 'first:player') : null;

  // ---------- the card ----------

  const boxes = new Map<number, HTMLButtonElement>();
  const theirs = new Map<number, HTMLElement>();
  const head = () =>
    el('div', { class: 'yacht-row yacht-head', 'aria-hidden': 'true' }, el('span', { class: 'yacht-headings' }, el('span', {}), el('span', { text: 'You' })), el('span', { class: 'yacht-them', text: 'Computer' }));
  const row = (box: number): HTMLElement => {
    const mine = el(
      'button',
      { type: 'button', class: 'yacht-box', 'data-box': BOXES[box], on: { click: () => void press(box) } },
      el(
        'span',
        { class: 'yacht-name' },
        box < 6 ? el('span', { class: 'yacht-pipface', html: dieSvg(box + 1) }) : null,
        el('span', { text: boxName(box) }),
      ),
      el('span', { class: 'yacht-value' }),
    );
    const other = el('span', { class: 'yacht-theirs', 'data-their': BOXES[box] });
    boxes.set(box, mine);
    theirs.set(box, other);
    return el('div', { class: 'yacht-row' }, mine, other);
  };
  const foot = (name: string, note: string, id: string) => {
    const values = SEATS.map((seat) => el('span', { class: seat === 'player' ? 'yacht-value' : 'yacht-theirs', 'data-foot': `${id}-${seat}` }));
    const element = el(
      'div',
      { class: `yacht-row yacht-foot is-${id}` },
      el('span', { class: 'yacht-footname' }, el('span', { class: 'yacht-name' }, el('span', {}, name, el('small', { text: note }))), values[0]),
      values[1],
    );
    return { element, values };
  };
  const towards = foot('Upper total', `${UPPER_BONUS} extra at ${UPPER_TARGET}`, 'upper');
  const meter = el('span', { class: 'yacht-meter', 'aria-hidden': 'true' }, el('span', {}));
  towards.element.querySelector('.yacht-footname .yacht-name')!.append(meter);
  const bonus = foot('Bonus', `for ${UPPER_TARGET} or more`, 'bonus');
  const extras = foot('More Yachts', `${YACHT_BONUS} each`, 'extra');
  const totals = foot('Total', '', 'total');

  const sheet = el(
    'section',
    { class: 'yacht-sheet', 'aria-label': 'The score cards' },
    el('div', { class: 'yacht-block' }, head(), ...[0, 1, 2, 3, 4, 5].map(row), towards.element, bonus.element),
    el('div', { class: 'yacht-block' }, head(), ...[6, 7, 8, 9, 10, 11, 12].map(row), extras.element),
    el('div', { class: 'yacht-totals' }, totals.element),
  );

  // ---------- the dice ----------

  const dice = [0, 1, 2, 3, 4].map((i) => {
    const die = createDie({ onPress: () => keep(i) });
    die.element.dataset.id = `die-${i}`;
    return die;
  });
  const tray = el('div', { class: 'yacht-dice' }, ...dice.map((die) => die.element));
  const prompt = createPrompt();
  const throwButton = button({ label: 'Throw the dice', id: 'throw', look: 'primary', onPress: () => press0('throw') });
  throwButton.classList.add('yacht-throw');
  const said = el('p', { class: 'yacht-said', role: 'status', 'aria-live': 'polite' });
  const side = el('div', { class: 'yacht-side' }, prompt.element, tray, throwButton, said);
  root.append(sheet, side);

  const match: TableMatch<YachtState> = new TableMatch<YachtState>({
    engine: yachtEngine,
    context,
    next(state) {
      if (opening && !state.opened && state.throwNo === 0) return { choose: () => opening, pause: 0 };
      if (state.turn !== 'computer') return 'player';
      const move = chooseMove(viewFor(state, 'computer'), level, rngFor(seed, 'ai', state.throwNo));
      return { choose: () => move, pause: move.startsWith('keep') ? 'beat' : move === 'throw' ? 'think' : 'read' };
    },
    async show(state, { move, before, pacer }) {
      root.dataset.ready = 'false';
      hint = null;
      if (move === 'throw' && before) {
        const thrown = dice.flatMap((die, i) => (before.throws > 0 && before.kept[i] ? [] : [{ die, value: state.dice[i]! }]));
        // The card waits until the dice have settled before it says what they are worth.
        render({ ...state, dice: before.dice, throws: before.throws }, true);
        tray.classList.remove('is-spent');
        tumbling = throwDice(thrown, tumbleMs(context.settings.get('speed'), context.platform.reducedMotion()));
        await tumbling.done;
        tumbling = null;
        if (closed) return;
      }
      render(state, true);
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
      const yachts = state.yachts.player;
      const over = state.phase === 'over';
      const summary = [`${you} to ${computer}`];
      if (over) summary.push(you === computer ? 'A tie, so you win it' : `${won ? 'You' : 'The computer'} won by ${Math.abs(you - computer)}`);
      if (yachts > 0) summary.push(`You threw ${yachts} ${yachts === 1 ? 'Yacht' : 'Yachts'}`);
      return {
        measures: over ? { ...(won ? { score: you } : {}), top: you } : {},
        highlights: { you, computer, yachts },
        summary,
      };
    },
  });

  // ---------- touches ----------

  function press0(move: Move): void {
    if (!swallow) match.play(move);
  }

  function keep(i: number): void {
    if (swallow) return;
    if (!match.awaitingPlayer) return context.ui.toast('Wait for your turn.', { tone: 'refuse' });
    match.play(`keep:${i}`);
  }

  async function press(box: number): Promise<void> {
    if (swallow) return;
    if (!match.awaitingPlayer) return context.ui.toast('Wait for your turn.', { tone: 'refuse' });
    const state = match.state;
    const choices = choicesFor(state);
    const choice = choices.find((c) => c.box === box);
    const move = `fill:${BOXES[box]}`;
    if (choice?.points === 0 && choices.some((c) => c.points > 0)) {
      const answer = await context.ui.ask({
        title: `Put 0 in ${boxName(box)}?`,
        message: 'These dice would score in another box. A box can’t be changed once it is filled.',
        buttons: [
          { id: 'back', label: 'Choose another', primary: true },
          { id: 'zero', label: 'Put 0 there' },
        ],
      });
      if (answer !== 'zero' || closed || match.state !== state) return;
    }
    match.play(move);
  }

  function showHint(): void {
    if (!match.awaitingPlayer) return context.ui.toast('Wait for your turn.', { tone: 'refuse' });
    const state = match.state;
    hint = hintFor(viewFor(state, 'player'), rngFor(seed, 'hint', state.throwNo));
    if (!hint) return context.ui.toast('Throw the dice first, then ask again.');
    render(state);
  }

  function hurry(): void {
    swallow = false;
    if (tumbling) {
      swallow = true;
      tumbling.hurry();
      // Only this tap: whatever it was is over by the next turn of the screen.
      window.setTimeout(() => (swallow = false), 350);
    } else if (!match.awaitingPlayer) match.pacer.hurry();
  }

  // ---------- drawing ----------

  function render(state: YachtState, busy = false): void {
    const mine = state.turn === 'player' && state.phase === 'turn';
    const offers = mine && !busy && state.throws > 0 ? choicesFor(state) : [];
    const filled = state.cards.player.filter((points) => points !== null).length;
    context.chrome.setStatus(`Turn ${Math.min(13, filled + 1)} of 13 · ${manifest.settingLabel(level)}`);
    sheet.classList.toggle('is-theirs', state.turn === 'computer' && state.phase === 'turn');

    for (const [box, element] of boxes) {
      const points = state.cards.player[box]!;
      const offer = offers.find((c) => c.box === box);
      const value = element.querySelector('.yacht-value')!;
      value.textContent = points !== null ? String(points) : offer ? String(offer.points) : '';
      element.classList.toggle('is-filled', points !== null);
      element.classList.toggle('is-offer', offer !== undefined);
      element.classList.toggle('is-nought', offer?.points === 0);
      element.classList.toggle('is-barred', points === null && offers.length > 0 && !offer);
      element.classList.toggle('is-hint', hint?.decision.kind === 'fill' && hint.decision.box === box);
      element.classList.toggle('is-new', state.last?.seat === 'player' && state.last.box === box && state.throws === 0);
      const words = points !== null ? `filled with ${points}` : offer ? `would score ${offer.points}` : 'empty';
      element.setAttribute('aria-label', `${boxName(box)}: ${words}`);

      const other = theirs.get(box)!;
      const their = state.cards.computer[box]!;
      other.textContent = their === null ? '' : String(their);
      other.classList.toggle('is-new', state.last?.seat === 'computer' && state.last.box === box);
      other.setAttribute('aria-label', `Computer, ${boxName(box)}: ${their ?? 'empty'}`);
    }

    for (const [i, seat] of SEATS.entries()) {
      const card = state.cards[seat];
      const upper = upperTotal(card);
      const upperFull = card.slice(0, 6).every((points) => points !== null);
      towards.values[i]!.textContent = `${upper}`;
      bonus.values[i]!.textContent = upper >= UPPER_TARGET ? String(UPPER_BONUS) : upperFull ? '0' : '';
      extras.values[i]!.textContent = state.extras[seat] > 0 ? String(state.extras[seat] * YACHT_BONUS) : '';
      totals.values[i]!.textContent = String(scoreOf(state, seat));
    }
    const upper = upperTotal(state.cards.player);
    (meter.firstElementChild as HTMLElement).style.width = `${Math.min(100, (upper / UPPER_TARGET) * 100)}%`;
    // A phone has room for the first part only.
    towards.element
      .querySelector('small')!
      .replaceChildren(
        upper >= UPPER_TARGET ? `${UPPER_BONUS} extra` : `${UPPER_TARGET - upper} more`,
        el('span', { class: 'yacht-wide', text: upper >= UPPER_TARGET ? ' is yours' : ` for ${UPPER_BONUS}` }),
      );

    for (const [i, die] of dice.entries()) {
      die.set(state.dice[i] ?? 0);
      die.setKept(state.kept[i]!);
      die.element.classList.toggle('is-suggested', hint?.decision.kind === 'throw' && hint.decision.keep[i]!);
    }
    // Last turn's dice stay to be seen, faded, until the next throw.
    tray.classList.toggle('is-spent', state.throws === 0);

    throwButton.style.visibility = mine && state.throws < 3 ? '' : 'hidden';
    throwButton.querySelector('.btn-label')!.textContent = state.throws === 0 ? 'Throw the dice' : `Throw again (${3 - state.throws} left)`;
    throwButton.disabled = busy || (state.throws > 0 && state.kept.every(Boolean));

    prompt.set(sentence(state));
    said.textContent = lastWords(state);
    context.chrome.setActions([{ id: 'hint', label: 'Hint', icon: 'hint', onPress: showHint, disabled: state.phase === 'over' }]);
  }

  function sentence(state: YachtState): string {
    if (state.phase === 'over') {
      const you = scoreOf(state, 'player');
      const computer = scoreOf(state, 'computer');
      return you === computer ? `${you} each: a tie counts as yours` : `${winnerOf(state) === 'player' ? 'You win' : 'The computer wins'}: ${you} to ${computer}`;
    }
    if (state.turn === 'computer') {
      return state.throws === 0 ? 'The computer’s turn' : `The computer’s ${THROW_WORDS[state.throws]} throw`;
    }
    if (hint) return hint.text;
    if (state.throws === 0) return 'Your turn: you have 3 throws';
    if (state.throws === 3) return 'No throws left. Choose a box.';
    return `${throwsLeft(state.throws)}. Tap dice to keep, or choose a box.`;
  }

  function lastWords({ last }: YachtState): string {
    if (!last) return '';
    const who = last.seat === 'player' ? 'You' : 'The computer';
    const extra = last.bonus ? ` Another Yacht: ${YACHT_BONUS} bonus!` : '';
    return `${who} put ${last.points} in ${boxName(last.box)}.${extra}`;
  }

  root.addEventListener('pointerdown', hurry, true);
  render(match.state, true);
  void match.start();

  return {
    snapshot: () => match.snapshot(),
    leave: () => match.leave(),
    unmount() {
      closed = true;
      match.stop();
      tumbling?.hurry();
      root.removeEventListener('pointerdown', hurry, true);
    },
  };
}

export const game: GameModule<YachtState> = { manifest, engine: yachtEngine, mount };
