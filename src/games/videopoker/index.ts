// The Video Poker table: the odds always on view, five cards with a Hold button under each, the bank, the
// coins in play and one gold button that is always the next thing to do.
import './videopoker.css';
import type { EndReport, GameContext, GameModule, MountedGame } from '../../contracts/game';
import { standardDeck } from '../../engine/cards';
import type { CardId } from '../../engine/cards';
import type { Move } from '../../engine/engine';
import type { Pile } from '../../engine/solitaire';
import { Pacer } from '../../table/match';
import { createPrompt } from '../../table/seats';
import { CardStage } from '../../table/stage';
import type { TableLayout, TableSpace } from '../../table/layout';
import { button } from '../../ui/components';
import { el } from '../../ui/dom';
import { bestHold } from './engine/best';
import type { Advice } from './engine/best';
import { evaluate, HAND_NAMES, HANDS, MAX_BET, NOTHING, payingCards } from './engine/hands';
import { canFinish, canRepeat, drawMove, FULL_GAME_HANDS, videoPokerEngine, WIN_COINS } from './engine/videopoker';
import type { VideoPokerState } from './engine/videopoker';
import { manifest } from './manifest';
import { createOdds } from './odds';

/** A second tap this soon after the main button is taken for the same tap. */
const DOUBLE_TAP_MS = 350;
const PLACES = [0, 1, 2, 3, 4];
const GAP = 1.12;
/** Room at each side for the ring round a marked card, in card widths. */
const SIDE = 0.07;
/** Pixels kept under the cards for the Hold buttons. */
const HOLD_ROOM = 66;
const MAX_CARD = 170;

/** The paying hands in a sentence, in the order of HANDS. */
const MADE = ['a royal flush', 'a straight flush', 'four of a kind', 'a full house', 'a flush', 'a straight', 'three of a kind', 'two pairs', 'a paying pair'];

interface Extra {
  held: number[];
  hinted: boolean;
}

function layout(space: TableSpace): TableLayout {
  const width = 4 * GAP + 1 + 2 * SIDE;
  const cardWidth = Math.max(24, Math.min(MAX_CARD, (space.width - 16) / width, (space.height - 16 - HOLD_ROOM) / 1.4));
  const cardHeight = cardWidth * 1.4;
  // Cards are dealt from, and thrown away to, a place just above the middle of the table.
  const off = (id: string, label: string) => ({ id, label, x: SIDE + 2 * GAP, y: -1.25, hidden: true });
  return {
    width,
    height: 1 + HOLD_ROOM / cardHeight,
    maxCardWidth: MAX_CARD,
    align: 'middle',
    piles: [
      off('deck', 'The pack'),
      off('away', 'Cards thrown away'),
      ...PLACES.map((i) => ({ id: `h${i}`, label: `Card ${i + 1}`, x: SIDE + i * GAP, y: 0, slot: 'outline' as const })),
    ],
    pins: PLACES.map((i) => ({ id: `hold${i}`, x: SIDE + i * GAP + 0.5, y: 1 + 38 / cardHeight })),
  };
}

/** The five places, any thrown-away cards, and the rest of the pack. */
function pilesOf(cards: readonly (CardId | null)[], thrown: readonly CardId[] = []): Pile[] {
  const used = new Set<CardId>([...cards.filter((card): card is CardId => card !== null), ...thrown]);
  const faces = (list: readonly CardId[], faceUp: boolean) => list.map((id) => ({ id, faceUp }));
  return [
    { id: 'deck', cards: faces(standardDeck().filter((card) => !used.has(card)), false) },
    { id: 'away', cards: faces(thrown, false) },
    ...PLACES.map((i) => ({ id: `h${i}`, cards: cards[i] ? faces([cards[i]!], true) : [] })),
  ];
}

const coins = (n: number): string => `${n.toLocaleString('en-GB')} ${n === 1 ? 'coin' : 'coins'}`;

function report(state: VideoPokerState): Omit<EndReport, 'ending' | 'moves'> {
  const best = state.best === NOTHING ? 'none' : HAND_NAMES[HANDS[state.best]!];
  return {
    measures: { coins: state.most },
    highlights: {
      hands: state.hands,
      mostCoins: state.most,
      coins: state.coins,
      bestHand: best,
      // V10: the rewards pay a game this short by its time, not as a finished one.
      brief: state.hands < FULL_GAME_HANDS,
    },
    summary: [
      `${state.hands} ${state.hands === 1 ? 'hand' : 'hands'}`,
      `Most coins: ${state.most.toLocaleString('en-GB')}`,
      ...(state.best === NOTHING ? [] : [`Best hand: ${best.toLowerCase()}`]),
    ],
  };
}

function mount(context: GameContext<VideoPokerState>): MountedGame<VideoPokerState> {
  const root = context.root;
  root.classList.add('videopoker');
  const { resume, seed, options } = context.game;
  let state = resume ? resume.state : videoPokerEngine.create(seed, options);
  const moves: Move[] = [...(resume?.moves ?? [])];
  const extra = resume?.extra as Extra | undefined;
  let held: number[] = state.phase === 'draw' ? [...(extra?.held ?? [])] : [];
  let advice: Advice | null = state.phase === 'draw' && extra?.hinted ? bestHold(state.cards, state.bet) : null;

  const pacer = new Pacer(context.settings);
  let generation = 0;
  let moving = false;
  let disposed = false;
  let pressedAt = -DOUBLE_TAP_MS;
  let readyTimer = 0;

  // ---------- the furniture ----------

  const odds = createOdds();
  const prompt = createPrompt();
  prompt.element.classList.add('videopoker-prompt');
  const felt = el('div', { class: 'videopoker-felt' });

  const bankCount = el('strong', { class: 'videopoker-count' });
  const bankAim = el('span', { class: 'videopoker-small' });
  const bankCoin = el('span', { class: 'videopoker-coin', 'aria-hidden': 'true' });
  const bank = el(
    'button',
    { type: 'button', class: 'videopoker-box videopoker-bank', 'data-id': 'bank', on: { click: () => addCoin() } },
    bankCoin,
    el('span', { class: 'videopoker-bank-words' }, el('span', { text: 'Your coins' }), bankAim),
    bankCount,
  );
  const slots = Array.from({ length: MAX_BET }, () => el('span', { class: 'videopoker-slot', 'aria-hidden': 'true' }));
  const betWords = el('span', { class: 'videopoker-bet-words' });
  const betBox = el('div', { class: 'videopoker-box videopoker-bet' }, betWords, el('span', { class: 'videopoker-slots' }, ...slots));

  /** A button that stays put while its words and purpose change, so that no tap is ever lost. */
  const changing = (kind: string) => {
    let action = () => {};
    const element = button({ label: '', onPress: () => action() });
    element.classList.add(kind);
    const label = element.querySelector<HTMLElement>('.btn-label')!;
    return {
      element,
      set(next: { id: string; text: string; press: () => void } | null) {
        element.style.visibility = next ? '' : 'hidden';
        element.disabled = !next;
        if (!next) return void delete element.dataset.id;
        element.dataset.id = next.id;
        label.textContent = next.text;
        action = next.press;
      },
    };
  };
  const left = changing('videopoker-side');
  const main = changing('videopoker-main');
  const right = changing('videopoker-side');
  const controls = el(
    'div',
    { class: 'videopoker-controls' },
    bank,
    betBox,
    el('div', { class: 'videopoker-buttons' }, left.element, main.element, right.element),
  );

  const winWords = el('p');
  const winPanel = el(
    'section',
    { class: 'videopoker-win', 'aria-label': 'You’ve doubled your coins!' },
    el('h2', { text: 'You’ve doubled your coins!' }),
    winWords,
    el(
      'div',
      { class: 'videopoker-win-buttons' },
      button({ label: 'Finish', id: 'finish-now', look: 'primary', onPress: () => play('finish') }),
      button({ label: 'Keep playing', id: 'keep', onPress: () => play('keep') }),
    ),
  );
  winPanel.hidden = true;

  root.append(odds.element, prompt.element, felt, el('div', { class: 'videopoker-money' }, controls, winPanel));

  const stage = new CardStage(felt, {
    layout,
    settings: context.settings,
    reducedMotion: () => context.platform.reducedMotion(),
    handlers: {
      tap(at) {
        if (at.pile.startsWith('h') && at.index >= 0) toggle(Number(at.pile.slice(1)));
      },
    },
  });

  const holds = PLACES.map((i) => {
    const element = el('button', { type: 'button', class: 'btn btn-plain videopoker-hold', 'data-id': `hold-${i + 1}`, on: { click: () => toggle(i) } });
    // Kept from the card table, which would take the touch for its own.
    element.addEventListener('pointerdown', (event) => event.stopPropagation());
    stage.pin(`hold${i}`, element);
    return element;
  });

  // ---------- what the player does ----------

  function toggle(place: number): void {
    if (state.phase !== 'draw') return;
    held = held.includes(place) ? held.filter((i) => i !== place) : [...held, place].sort();
    save();
    mark();
  }

  function addCoin(): void {
    if (state.phase === 'bet' && state.coins > 0) play('coin');
  }

  function hint(): void {
    if (state.phase !== 'draw') return;
    advice = bestHold(state.cards, state.bet);
    save();
    mark();
  }

  /** The main button, guarded against a double tap dealing or drawing twice. */
  function press(move: Move): void {
    const now = context.platform.now();
    if (now - pressedAt < DOUBLE_TAP_MS) return;
    pressedAt = now;
    play(move);
  }

  function play(move: Move): void {
    if (disposed || state.phase === 'over') return;
    const applied = videoPokerEngine.apply(state, move);
    if (!applied.ok) return context.ui.toast(applied.reason, { tone: 'refuse' });
    const before = state;
    const kept = held;
    state = applied.state;
    moves.push(move);
    held = [];
    advice = null;
    save();
    const shown = show(before, move, kept);
    if (state.phase === 'over') finish(move === 'finish' ? undefined : shown.then(() => pacer.wait('read')));
  }

  function finish(flourish?: Promise<unknown>): void {
    context.finish({ ...report(state), ending: state.won ? 'won' : 'natural', moves: moves.length }, flourish);
  }

  // ---------- showing it ----------

  async function show(before: VideoPokerState | null, move: Move | null, kept: number[] = []): Promise<void> {
    const mine = ++generation;
    moving = true;
    delete root.dataset.wait;
    window.clearTimeout(readyTimer);
    stage.flag('videopoker-pays');
    stage.flag('videopoker-hop');
    stage.flag('videopoker-hinted');
    stage.select();
    const drawn = move?.startsWith('draw:') ?? false;
    // The result stays unsaid until the cards are down.
    describe(drawn ? before! : state, true);
    if (before && state.bet > before.bet) slide(before.bet, state.bet);

    const stagger = Math.round(stage.moveMs * 0.6);
    if (drawn) {
      const thrown = before!.cards.filter((_, i) => !kept.includes(i));
      await stage.show(pilesOf(before!.cards.map((card, i) => (kept.includes(i) ? card : null)), thrown));
      if (mine !== generation || disposed) return;
      await stage.show(pilesOf(state.cards, thrown), { stagger });
    } else {
      const dealt = state.phase === 'draw' && before !== null && before.hands !== state.hands;
      // The last hand leaves the table before the next arrives.
      if (dealt && before.cards.length > 0) {
        await stage.show(pilesOf([]));
        if (mine !== generation || disposed) return;
      }
      await stage.show(pilesOf(state.cards), dealt ? { stagger } : { animate: move !== null });
    }
    if (mine !== generation || disposed) return;
    settle(drawn);
  }

  /** Everything is in its place. */
  function settle(celebrate: boolean): void {
    moving = false;
    mark();
    // A rarer hand is marked a little more warmly, as a finished Spider suit is.
    const made = celebrate && (state.paid ?? 0) > 0 ? evaluate(state.cards) : NOTHING;
    root.classList.toggle('videopoker-rare', made <= 3);
    if (made <= 6) stage.flag('videopoker-hop', payingCards(state.cards));
    const wait = Math.max(0, pressedAt + DOUBLE_TAP_MS - context.platform.now());
    readyTimer = window.setTimeout(() => {
      root.dataset.wait = state.phase;
    }, wait);
  }

  /** A tap while cards are on their way brings them straight to their places. */
  function hurry(): void {
    // Also cuts short the moment's pause before the end panel.
    pacer.hurry();
    if (!moving || disposed) return;
    generation++;
    for (const card of stage.element.querySelectorAll<HTMLElement>('.card')) {
      card.style.transition = '';
      for (const animation of card.getAnimations({ subtree: true })) animation.finish();
    }
    void stage.show(pilesOf(state.cards), { animate: false });
    settle(false);
  }

  /** The words, the numbers, the table of odds and the buttons. */
  function describe(seen: VideoPokerState, busy: boolean): void {
    const drawing = seen.phase === 'draw' && !busy;
    const final = seen.paid !== null && !busy;
    const made = (drawing || final) && seen.cards.length === 5 ? evaluate(seen.cards) : NOTHING;
    odds.set({ bet: seen.bet || seen.lastBet || 1, lit: made, aim: advice && !busy ? advice.aim : NOTHING });
    root.dataset.phase = state.phase;
    root.dataset.coins = String(seen.coins);
    root.dataset.bet = String(state.bet);
    root.dataset.hand = String(state.hands);

    bankCount.textContent = seen.coins.toLocaleString('en-GB');
    bankAim.textContent = seen.won ? 'You’ve won' : `Reach ${WIN_COINS} to win`;
    bank.setAttribute('aria-label', `Your coins: ${seen.coins}.${state.phase === 'bet' && state.coins > 0 ? ' Tap to put one in.' : ''}`);
    bank.disabled = state.phase !== 'bet' || state.coins === 0 || state.bet >= MAX_BET;
    betWords.textContent = state.bet > 0 ? `In play: ${coins(state.bet)}` : 'In play: none';
    slots.forEach((slot, i) => slot.classList.toggle('is-full', i < state.bet));

    context.chrome.setStatus(state.hands > 0 ? `Hand ${state.hands}` : '');
    context.chrome.setActions([
      { id: 'hint', label: 'Hint', icon: 'hint', onPress: hint, disabled: state.phase !== 'draw' },
      ...(canFinish(state) && state.phase === 'bet' ? [{ id: 'finish', label: 'Finish', icon: 'finish' as const, primary: true, onPress: () => play('finish') }] : []),
    ]);

    const add = { id: 'add', text: 'Add a coin', press: addCoin };
    if (state.phase === 'draw') {
      left.set(null);
      main.set({ id: 'draw', text: 'Draw', press: () => press(drawMove(held)) });
      right.set(null);
    } else if (state.phase === 'bet' && state.bet > 0) {
      left.set(add);
      main.set({ id: 'deal', text: 'Deal', press: () => press('deal') });
      right.set({ id: 'back', text: 'Take one back', press: () => play('back') });
    } else if (canRepeat(state)) {
      left.set(add);
      main.set({ id: 'again', text: 'Same again', press: () => press('again') });
      right.set(null);
    } else {
      left.set(null);
      main.set(state.phase === 'bet' ? add : null);
      right.set(null);
    }

    const asking = state.phase === 'won' && !busy;
    winPanel.hidden = !asking;
    controls.hidden = asking;
    winWords.textContent = `You have ${coins(state.coins)}. Finish now, or keep playing for a bigger pile. The win is yours either way.`;
    for (const hold of holds) hold.style.visibility = state.phase === 'draw' ? '' : 'hidden';
    prompt.set(sentence(seen, busy));
  }

  function sentence(seen: VideoPokerState, busy: boolean): string {
    if (seen.phase === 'draw' && busy) return state.phase === 'draw' ? 'Dealing…' : 'Drawing…';
    if (seen.phase === 'draw') {
      if (advice) return advice.text;
      const made = evaluate(seen.cards);
      return made === NOTHING ? 'Tap the cards to keep, then Draw.' : `You already have ${MADE[made]}. Keep what you like, then Draw.`;
    }
    if (state.bet > 0) return state.bet === 1 ? 'Tap Deal, or add more coins.' : `${coins(state.bet)} in. Tap Deal, or add more.`;
    if (seen.paid !== null) {
      const result = seen.paid > 0 ? `${HAND_NAMES[HANDS[evaluate(seen.cards)]!]}: you win ${coins(seen.paid)}.` : 'Nothing this time.';
      return seen.coins === 0 ? `${result} Your coins have run out.` : result;
    }
    return 'Put in 1 to 5 coins.';
  }

  /** Marks on the cards and Hold buttons: held, suggested, paying. */
  function mark(): void {
    const drawing = state.phase === 'draw';
    stage.select(drawing ? held.map((i) => state.cards[i]!) : []);
    stage.flag('videopoker-hinted', drawing && advice ? advice.held.map((i) => state.cards[i]!) : []);
    stage.flag('videopoker-pays', !drawing && (state.paid ?? 0) > 0 ? payingCards(state.cards) : []);
    for (const [i, hold] of holds.entries()) {
      const on = held.includes(i);
      hold.textContent = on ? '✓ Held' : `Hold ${i + 1}`;
      hold.classList.toggle('is-held', on);
      hold.classList.toggle('is-suggested', drawing && (advice?.held.includes(i) ?? false));
      hold.setAttribute('aria-pressed', String(on));
    }
    for (const card of stage.element.querySelectorAll<HTMLElement>('.card')) {
      const place = drawing && card.dataset.pile!.startsWith('h') ? Number(card.dataset.pile!.slice(1)) : -1;
      card.classList.toggle('videopoker-held', held.includes(place));
    }
    if (!moving) describe(state, false);
  }

  /** Coins crossing from the bank to the places in play. */
  function slide(from: number, to: number): void {
    const duration = stage.moveMs;
    if (duration === 0) return;
    const start = bankCoin.getBoundingClientRect();
    for (let i = from; i < to; i++) {
      const end = slots[i]!.getBoundingClientRect();
      const coin = el('span', { class: 'videopoker-coin videopoker-flying', 'aria-hidden': 'true' });
      coin.style.left = `${end.left}px`;
      coin.style.top = `${end.top}px`;
      document.body.append(coin);
      void coin
        .animate([{ transform: `translate(${start.left - end.left}px, ${start.top - end.top}px)` }, { transform: 'none' }], {
          duration: duration + 80,
          delay: (i - from) * 50,
          easing: 'cubic-bezier(.25,.75,.3,1)',
          fill: 'backwards',
        })
        .finished.catch(() => undefined)
        .then(() => coin.remove());
    }
  }

  const save = (): void => context.save(snapshot());
  const snapshot = () => ({ moves: [...moves], state, extra: { held: [...held], hinted: advice !== null } satisfies Extra });

  root.addEventListener('pointerdown', hurry, true);
  save();
  void show(null, null).then(() => {
    // A game that ended as the app closed is recorded now.
    if (!disposed && state.phase === 'over') finish();
  });

  return {
    snapshot,
    leave() {
      if (state.hands === 0) return null;
      const ending = state.won ? 'won' : state.phase === 'over' ? 'natural' : 'early';
      return { ...report(state), ending, moves: moves.length };
    },
    unmount() {
      disposed = true;
      window.clearTimeout(readyTimer);
      pacer.stop();
      root.removeEventListener('pointerdown', hurry, true);
      for (const coin of document.querySelectorAll('.videopoker-flying')) coin.remove();
      stage.dispose();
    },
  };
}

export const game: GameModule<VideoPokerState> = { manifest, engine: videoPokerEngine, mount };
