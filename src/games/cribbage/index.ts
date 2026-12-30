// The Cribbage table: draws the position, takes the player's touches and lets the computer have its
// turns. The rules are in engine/; this file holds none of them.
import type { GameContext, GameModule, MountedGame } from '../../contracts/game';
import { cardWords, standardDeck, valueOf } from '../../engine/cards';
import type { CardId } from '../../engine/cards';
import type { Move } from '../../engine/engine';
import { rngFor } from '../../engine/rng';
import type { Pile } from '../../engine/solitaire';
import { TableMatch } from '../../table/match';
import { createPrompt, createSeat } from '../../table/seats';
import { CardStage } from '../../table/stage';
import { button } from '../../ui/components';
import { el } from '../../ui/dom';
import { createBoard } from './board';
import './cribbage.css';
import { chooseMove } from './engine/ai';
import type { Level } from './engine/ai';
import { canPlay, cribbageEngine, showing, skunk } from './engine/cribbage';
import type { CribbageState } from './engine/cribbage';
import { viewFor } from './engine/view';
import { pegCall } from './engine/words';
import { arrange } from './layout';
import type { Arrangement, Box } from './layout';
import { manifest } from './manifest';
import { drawShowPanel } from './show-panel';

const inShow = (state: CribbageState): boolean => state.show !== null && (state.phase === 'show' || state.phase === 'over');

function pilesOf(state: CribbageState): Pile[] {
  const counting = inShow(state) ? showing(state) : null;
  // Between hands the cards are gathered up again. After the cut for deal they stay to be seen.
  const gathered = state.phase === 'deal' && state.handNo > 0;
  const up = (ids: CardId[]) => ids.map((id) => ({ id, faceUp: true }));
  const down = (ids: CardId[]) => ids.map((id) => ({ id, faceUp: false }));
  const shown = counting ? new Set(counting.cards) : new Set<CardId>();
  const rest = (ids: CardId[]) => (gathered ? [] : ids.filter((id) => !shown.has(id)));
  const piles: Pile[] = [
    { id: 'cut-you', cards: up(state.cuts ? [state.cuts.player] : []) },
    { id: 'cut-them', cards: up(state.cuts ? [state.cuts.opponent] : []) },
    { id: 'hand', cards: up(rest(state.hands.player)) },
    { id: 'theirs', cards: down(rest(state.hands.opponent)) },
    { id: 'your-played', cards: up(rest(state.laid.player)) },
    { id: 'their-played', cards: up(rest(state.laid.opponent)) },
    { id: 'crib', cards: down(rest(state.crib)) },
    { id: 'show', cards: up(counting ? [...counting.cards].sort((a, b) => valueOf(a) - valueOf(b)) : []) },
    { id: 'starter', cards: up(state.starter && !gathered ? [state.starter] : []) },
  ];
  const placed = new Set(piles.flatMap((pile) => pile.cards.map((card) => card.id)));
  return [{ id: 'deck', cards: down(standardDeck().filter((id) => !placed.has(id))) }, ...piles];
}

const putAt = (element: HTMLElement, x: number, y: number, shift = ''): void => {
  element.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)${shift}`;
};
const fill = (element: HTMLElement, box: Box): void => {
  putAt(element, box.x, box.y);
  element.style.width = `${box.w}px`;
  element.style.height = `${box.h}px`;
};

/** Names one hand in the count. */
const handKey = (state: CribbageState): string => `${state.handNo}.${state.show?.index}`;

const mustSayGo = (state: CribbageState): boolean => state.phase === 'play' && state.turn === 'player' && !canPlay(state, 'player');

function mount(context: GameContext<CribbageState>): MountedGame<CribbageState> {
  const { seed, options, previous } = context.game;
  const level = (options.level ?? 'medium') as Level;
  let countFirst = options.count === 'on';
  /** "Just show me" for one hand. */
  let skipped = '';
  /** The hand whose total was asked for without its count. */
  let totalled = '';
  let chosen: CardId[] = [];
  let closed = false;

  // C5: the loser of the last game deals first. A replay needs this to be a move.
  const opening: Move | null = previous ? (previous.ending === 'won' ? 'deal:opponent' : 'deal:player') : null;

  const match: TableMatch<CribbageState> = new TableMatch<CribbageState>({
    engine: cribbageEngine,
    context,
    next(state) {
      const auto = () => ({
        choose: (s: CribbageState) => chooseMove(viewFor(s, 'opponent'), level, rngFor(seed, 'ai', s.handNo, s.hands.opponent.length)),
        // Time to take in what has just scored.
        pause: state.events.length > 0 ? ('read' as const) : ('think' as const),
      });
      switch (state.phase) {
        case 'start':
          return opening && state.cutNo === 0 ? { choose: () => opening, pause: 'beat' } : 'player';
        case 'discard':
          return state.discards.opponent.length === 0 ? auto() : 'player';
        case 'starter':
          return state.dealer === 'player' ? auto() : 'player';
        case 'play':
          if (state.turn === 'opponent') return auto();
          // C12: there is nothing to decide, so "Go" is said for the player, once they have seen why.
          return mustSayGo(state) ? { choose: () => 'player:go', pause: 'read' } : 'player';
        case 'clear':
          return { choose: () => 'clear', pause: 'read' };
        case 'show':
          // Every combination is still its own move, so the pegging and a saved game are just the same.
          return totalled === handKey(state) && state.show!.step < showing(state)!.count.items.length ? { choose: () => 'next', pause: 0 } : 'player';
        default:
          return 'player';
      }
    },
    async show(state, { move, before, pacer }) {
      over.dataset.ready = 'false';
      if (move !== 'guess') chosen = [];
      // At the start, and on resuming, the pegs are simply where they are.
      render(state, move !== null);
      const piles = pilesOf(state);
      if (move?.startsWith('deal')) await stage.deal(piles, 'deck', 45);
      else await stage.show(piles, { animate: move !== null });
      if (closed) return;
      mark(state);
      if (move?.endsWith(':go')) (move.startsWith('player') ? you : them).say('Go', 1800);
      if (before && state.cutNo !== before.cutNo && state.cuts) {
        context.ui.toast(`You cut the ${cardWords(state.cuts.player)}. The computer cut the ${cardWords(state.cuts.opponent)}.`);
      }
      // Let the last points be seen before the end panel covers them.
      if (state.phase === 'over' && move !== null) await pacer.wait('read');
    },
    waiting(state) {
      render(state);
      mark(state);
      over.dataset.ready = 'true';
    },
    report(state) {
      const { player, opponent } = state.score;
      const won = state.winner === 'player';
      const loser = won ? opponent : player;
      const kind = state.winner ? skunk(loser) : 'none';
      const summary = [`${player} to ${opponent}`];
      if (kind !== 'none') summary.push(`${kind === 'double' ? 'Double skunk' : 'Skunk'} ${won ? 'to you' : 'to the computer'}`);
      else if (state.winner) summary.push(`${won ? 'You' : 'The computer'} won by ${Math.abs(player - opponent)}`);
      if (state.best > 0) summary.push(`Your best hand: ${state.best}`);
      return {
        measures: { ...(won ? { margin: player - opponent } : {}), ...(state.best > 0 ? { bestHand: state.best } : {}) },
        highlights: { you: player, computer: opponent, bestHand: state.best, skunk: kind, winner: state.winner },
        summary,
      };
    },
  });

  // ---------- the table ----------

  const stage = new CardStage(context.root, {
    layout: (space) => {
      const state = match.state;
      const arrangement = arrange(space, {
        show: inShow(state),
        cribIsMine: state.dealer === 'player',
        spread: state.phase === 'starter' && state.dealer === 'opponent',
      });
      position(arrangement);
      return arrangement.table;
    },
    settings: context.settings,
    reducedMotion: () => context.platform.reducedMotion(),
    handlers: {
      tap: (at) => {
        const state = match.state;
        // While the table is only showing something, a tap means "get on with it".
        if (state.phase === 'clear' || mustSayGo(state)) return match.pacer.hurry();
        if (at.pile !== 'hand') return;
        const card = state.hands.player[at.index];
        if (!card) return;
        if (!match.awaitingPlayer) return context.ui.toast('Wait for your turn.', { tone: 'refuse' });
        if (state.phase === 'discard') {
          // A third card takes the place of the first chosen.
          chosen = chosen.includes(card) ? chosen.filter((c) => c !== card) : [...chosen, card].slice(-2);
          render(state);
          mark(state);
        } else if (state.phase === 'play') {
          if (!match.play(`player:play:${card}`)) stage.shake([card]);
        }
      },
    },
  });

  const over = el('div', { class: 'cribbage-over' });
  context.root.append(over);
  const board = createBoard();
  const them = createSeat({ name: 'Computer', bubble: 'right' });
  const you = createSeat({ name: 'You', bubble: 'right' });
  const count = el('div', { class: 'cribbage-count', 'data-id': 'count' });
  const callout = el('div', { class: 'cribbage-callout', role: 'status', 'aria-live': 'polite' });
  const cribLabel = el('div', { class: 'cribbage-label is-crib' });
  const starterLabel = el('div', { class: 'cribbage-label', text: 'Cut card' });
  const cutLabels = [el('div', { class: 'cribbage-label', text: 'Your card' }), el('div', { class: 'cribbage-label', text: 'Computer’s card' })] as const;
  const spread = el(
    'button',
    {
      type: 'button',
      class: 'cribbage-spread',
      'data-id': 'cut-pack',
      'aria-label': 'The pack, spread out. Tap anywhere to cut.',
      on: {
        click: (event) => {
          const box = spread.getBoundingClientRect();
          // From a keyboard there is no place tapped, so take the middle.
          const part = event.detail === 0 ? 0.5 : (event.clientX - box.left) / box.width;
          match.play(`lift:${Math.max(4, Math.min(36, 4 + Math.floor(part * 33)))}`);
        },
      },
    },
    ...Array.from({ length: 33 }, () => el('span', {})),
  );
  const panel = el('section', { class: 'cribbage-panel', 'aria-label': 'Counting the hands' });
  const prompt = createPrompt();
  const action = el('div', {});
  const dock = el('div', { class: 'cribbage-dock' }, prompt.element, action);
  over.append(board.element, them.element, you.element, count, callout, cribLabel, starterLabel, ...cutLabels, spread, panel, dock);

  /** Put everything where the latest arrangement says. */
  function position(a: Arrangement): void {
    putAt(board.element, a.board.x, a.board.y);
    board.size(a.board.w, a.board.h, a.boardUpright);
    putAt(them.element, a.theirTag.x, a.theirTag.y);
    putAt(you.element, a.yourTag.x, a.yourTag.y);
    over.style.setProperty('--card-w', `${a.cardWidth}px`);
    over.style.setProperty('--cribbage-count', `${a.count.size}px`);
    fill(count, { x: a.count.x - a.count.size / 2, y: a.count.y - a.count.size / 2, w: a.count.size, h: a.count.size });
    fill(callout, a.callout);
    const beside = (element: HTMLElement, spot: { x: number; y: number; w: number }) => {
      element.style.width = `${spot.w}px`;
      putAt(element, spot.x - spot.w, spot.y, ' translateY(-50%)');
    };
    beside(cribLabel, a.cribLabel);
    beside(starterLabel, a.starterLabel);
    beside(cutLabels[0], a.cutLabels[0]);
    beside(cutLabels[1], a.cutLabels[1]);
    fill(spread, a.spread);
    fill(panel, a.panel);
    dock.style.width = `${a.dock.w}px`;
    dock.style.top = 'auto';
    dock.style.bottom = `${a.dock.bottom}px`;
    putAt(dock, a.dock.x - a.dock.w / 2, 0);
  }

  /** The words, numbers and buttons for a position. */
  function render(state: CribbageState, moved = true): void {
    const counting = inShow(state);
    const { phase } = state;
    const dealt = state.handNo > 0;
    context.chrome.setStatus(dealt ? `Hand ${state.handNo} · ${manifest.settingLabel(level)}` : manifest.settingLabel(level));
    board.set(state.score, state.back, moved ? stage.moveMs * 3 : 0);

    them.element.hidden = counting;
    you.element.hidden = counting;
    them.setActive(phase === 'play' && state.turn === 'opponent');
    you.setActive(phase === 'play' && state.turn === 'player');
    them.setBadges(state.dealer === 'opponent' && dealt ? ['Dealer'] : []);
    you.setBadges(state.dealer === 'player' && dealt ? ['Dealer'] : []);

    const playing = phase === 'play' || phase === 'clear' || (phase === 'over' && !counting);
    count.hidden = !playing;
    count.replaceChildren(el('span', { text: 'Count' }), el('strong', { text: String(state.total) }));
    callout.hidden = counting;
    callout.replaceChildren(
      ...state.events.map((score) =>
        el('div', { class: 'cribbage-scored' }, pegCall(score), el('small', { text: `${score.by === 'player' ? 'You' : 'Computer'} +${score.points}` })),
      ),
    );

    const hasCrib = dealt && !counting && phase !== 'deal';
    cribLabel.hidden = !hasCrib;
    cribLabel.textContent = state.dealer === 'player' ? 'Your crib' : 'Computer’s crib';
    starterLabel.hidden = !hasCrib || !state.starter;
    for (const label of cutLabels) label.hidden = !state.cuts;
    spread.hidden = !(phase === 'starter' && state.dealer === 'opponent');

    panel.hidden = !counting;
    if (counting) {
      const hand = showing(state)!;
      const key = handKey(state);
      const ask = countFirst && phase === 'show' && hand.owner === 'player' && state.show!.step === 0 && state.show!.guess === null && skipped !== key;
      drawShowPanel(panel, state, ask, totalled === key, {
        next: () => void match.play('next'),
        guess: (n) => void match.play(`guess:${n}`),
        skip: () => {
          skipped = key;
          render(match.state);
        },
        total: () => {
          totalled = key;
          match.play('next');
        },
      });
    }

    dock.hidden = counting;
    const [words, act] = instruction(state);
    prompt.set(words);
    action.replaceChildren(...(act ? [act] : []));
  }

  /** What to do now, and the button for it. */
  function instruction(state: CribbageState): [string, HTMLElement?] {
    const act = (label: string, id: string, move: () => Move, disabled = false) =>
      button({ label, id, look: 'primary', disabled, onPress: () => void match.play(move()) });
    const mine = state.dealer === 'player';
    switch (state.phase) {
      case 'start':
        if (opening && state.cutNo === 0) return ['The loser of the last game deals first'];
        return state.cutNo === 0
          ? ['Cut to see who deals first. The lower card deals.', act('Cut the cards', 'cut', () => 'cut')]
          : ['The same rank each. Cut again.', act('Cut again', 'cut', () => 'cut')];
      case 'deal':
        if (state.handNo === 0) return [mine ? 'Your card is lower: you deal first' : 'The computer’s card is lower: it deals first', act('Deal', 'deal', () => 'deal')];
        return [mine ? 'Your turn to deal' : 'The computer deals next', act('Deal', 'deal', () => 'deal')];
      case 'discard': {
        if (state.discards.player.length > 0) return ['The computer is choosing its two cards'];
        const whose = mine ? 'your crib' : 'the computer’s crib';
        const lead = state.handNo === 1 && opening ? (mine ? 'You deal first this time. ' : 'The computer deals first this time. ') : '';
        return [
          `${lead}Choose 2 cards for ${whose}`,
          act('Put in the crib', 'discard', () => `player:discard:${chosen.join(',')}`, chosen.length !== 2),
        ];
      }
      case 'starter':
        return [state.dealer === 'opponent' ? 'Cut the pack: tap anywhere along it' : 'The computer is cutting the pack'];
      case 'play':
        if (state.turn === 'opponent') return ['The computer’s turn'];
        if (canPlay(state, 'player')) return ['Your turn: play a card'];
        return ['None of your cards fits under 31, so it’s “Go”'];
      case 'clear':
        return [state.total === 31 ? 'Thirty-one. The count starts again.' : 'The count starts again'];
      case 'over':
        return [state.winner === 'player' ? 'You reach 121!' : 'The computer reaches 121'];
      default:
        return [''];
    }
  }

  /** Rings and greying on the cards. */
  function mark(state: CribbageState): void {
    if (inShow(state)) {
      const hand = showing(state)!;
      const item = totalled === handKey(state) ? undefined : hand.count.items[state.show!.step - 1];
      stage.select(item ? item.cards : []);
      stage.dim(item ? [...hand.cards, state.starter!].filter((card) => !item.cards.includes(card)) : []);
      return;
    }
    stage.select(state.phase === 'discard' ? chosen : []);
    // Cards from earlier counts of this hand are greyed, as are cards that won't go.
    const current = new Set(state.seq.map((p) => p.card));
    const spent = [...state.laid.player, ...state.laid.opponent].filter((card) => !current.has(card));
    const stuck = state.phase === 'play' && state.turn === 'player' ? state.hands.player.filter((card) => state.total + Math.min(10, valueOf(card)) > 31) : [];
    stage.dim([...spent, ...stuck]);
  }

  context.chrome.setActions([]);
  void match.start();

  return {
    snapshot: () => match.snapshot(),
    leave: () => match.leave(),
    optionsChanged(next) {
      countFirst = next.count === 'on';
      render(match.state);
    },
    unmount: () => {
      closed = true;
      match.stop();
      stage.dispose();
      board.dispose();
      over.remove();
    },
  };
}

export const game: GameModule<CribbageState> = { manifest, engine: cribbageEngine, mount };
