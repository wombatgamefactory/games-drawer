// The Euchre table: the player at the bottom, partner opposite, an opponent at each side.
import './euchre.css';
import type { GameContext, GameModule, MountedGame } from '../../contracts/game';
import { cardWords, suitWord } from '../../engine/cards';
import type { CardId } from '../../engine/cards';
import { TableMatch } from '../../table/match';
import { createPrompt, createSeat } from '../../table/seats';
import { CardStage } from '../../table/stage';
import { chooseMove, levelFor } from './engine/ai';
import type { Level } from './engine/ai';
import { isLeftBower, legalCards, winningPlay } from './engine/cards';
import { euchreEngine, isDecided, SEATS, sittingOut } from './engine/euchre';
import type { EuchreState, Seat } from './engine/euchre';
import { viewFor } from './engine/view';
import { manifest } from './manifest';
import { biddingPanel, createBoards, discardPanel, handPanel } from './panels';
import { layout, pilesOf, shownHand } from './table';
import { bidWords, NAMES, prompt as promptFor } from './words';

function report(state: EuchreState) {
  const [us, them] = state.score;
  const { tally } = state;
  const won = us > them;
  return {
    // Only a win has a margin worth remembering.
    measures: (won && isDecided(state.score) ? { margin: us - them } : {}) as Record<string, number>,
    highlights: {
      us, them,
      hands: tally.hands,
      marches: tally.marches[0],
      loneMarches: tally.loneMarches[0],
      euchresMade: tally.euchres[0],
      timesEuchred: tally.euchres[1],
    },
    summary: [`You ${us}, them ${them}`, `${tally.hands} ${tally.hands === 1 ? 'hand' : 'hands'}`],
  };
}

function mount(context: GameContext<EuchreState>): MountedGame<EuchreState> {
  const root = context.root;
  root.classList.add('euchre');
  const level = (context.game.options.level ?? 'medium') as Level;
  let chosen: CardId | null = null;
  let panel: HTMLElement | null = null;
  let disposed = false;

  const match: TableMatch<EuchreState> = new TableMatch({
    engine: euchreEngine,
    context,
    next(state) {
      if (state.phase === 'trickDone') return { choose: () => 'clear', pause: 'read' };
      if (state.phase === 'handDone' || state.turn === 0) return 'player';
      // A moment to take in who called what before the first card goes down.
      const opening = state.phase === 'play' && state.done.length === 0 && state.trick.length === 0;
      return { choose: () => chooseMove(viewFor(state, state.turn), levelFor(state.turn, level)), pause: opening ? 'read' : 'think' };
    },
    async show(state, { move }) {
      delete root.dataset.wait;
      close();
      chosen = null;
      stage.clearMarks();
      stage.dim();
      describe(state);
      const piles = pilesOf(state);
      const dealing = (move === null && !context.game.resume) || (move === 'next' && state.phase === 'bid1');
      const moving = dealing ? stage.deal(piles, 'up', 30) : stage.show(piles, { animate: move !== null });
      decorate(state);
      await moving;
      if (disposed) return;
      place();
      decorate(state);
    },
    waiting(state) {
      root.dataset.wait = state.phase === 'handDone' ? 'next' : state.phase === 'discard' ? 'discard' : state.phase === 'play' ? 'play' : 'bid';
      if (state.phase === 'handDone') open(handPanel(state, actions));
      else if (state.phase === 'discard') open(discardPanel(state, chosen, actions));
      else if (state.phase === 'play') dimUnplayable(state);
      else open(biddingPanel(state, actions));
    },
    report,
  });
  const actions = { play: (move: string) => void match.play(move) };

  const stage = new CardStage(root, {
    layout: (space) => {
      window.requestAnimationFrame(place);
      return layout(space);
    },
    settings: context.settings,
    reducedMotion: () => context.platform.reducedMotion(),
    handlers: {
      tap(at) {
        const state = match.state;
        const card = at.pile === 'south' ? shownHand(state)[at.index] : undefined;
        // Any tap on the table while others are busy means "get on with it".
        if (!match.awaitingPlayer) return match.pacer.hurry();
        if (!card) return;
        if (state.phase === 'discard') {
          if (chosen === card) return void match.play(`south:discard:${card}`);
          chosen = card;
          stage.select([card]);
          open(discardPanel(state, chosen, actions));
        } else if (state.phase === 'play') {
          if (!match.play(`south:${card}`)) stage.shake([card]);
        } else if (state.phase === 'bid1' || state.phase === 'bid2') {
          context.ui.toast('Choose trumps or pass first, with the buttons.');
        }
      },
    },
  });

  const seats = SEATS.map((id, seat) => {
    const made = createSeat({ name: NAMES[seat]!, bubble: (['above', 'right', 'right', 'left'] as const)[seat]! });
    made.element.dataset.seat = id;
    stage.pin(id, made.element);
    return made;
  });
  const prompt = createPrompt();
  stage.pin('prompt', prompt.element);
  const boards = createBoards();
  root.append(...boards.elements);

  /** Lets the panels sit just above the hand whatever size the cards are. */
  function place(): void {
    if (!disposed && stage.layout) root.style.setProperty('--euchre-card-h', `${stage.layout.cardHeight}px`);
  }

  function open(next: HTMLElement): void {
    close();
    panel = next;
    root.append(panel);
    prompt.set('');
    place();
  }

  function close(): void {
    panel?.remove();
    panel = null;
  }

  function describe(state: EuchreState): void {
    root.dataset.phase = state.phase;
    root.dataset.trumps = state.trumps ?? '';
    boards.set(state);
    prompt.set(promptFor(state));
    context.chrome.setStatus(`Hand ${state.tally.hands} · ${manifest.settingLabel(context.game.settingKey)}`);

    const out = sittingOut(state);
    const playing = state.phase === 'play' || state.phase === 'trickDone';
    const bidding = state.phase === 'bid1' || state.phase === 'bid2';
    const round = state.phase === 'bid2' || (state.bids.at(-1)?.round === 2) ? 2 : 1;
    // Bids stay up until the first card is led.
    const talking = bidding || state.phase === 'discard' || (playing && state.done.length === 0 && state.trick.length === 0);
    seats.forEach((made, index) => {
      const seat = index as Seat;
      made.setActive((bidding || state.phase === 'play' || state.phase === 'discard') && state.turn === seat);
      made.setBadges([...(state.dealer === seat ? ['Dealer'] : []), ...(state.maker === seat ? [state.alone ? 'Alone' : 'Called'] : [])]);
      made.setNote(out === seat && state.phase !== 'handDone' ? 'Sitting out' : '');
      const bid = talking ? state.bids.findLast((b) => b.seat === seat && b.round === round) : undefined;
      // While it is your turn to speak your own earlier word is just clutter.
      made.say(bid && !(seat === 0 && state.turn === 0 && bidding) ? bidWords(bid, state.dealer) : '');
    });
  }

  /** Marks the left bower as the trump it is, and the card that is winning a finished trick. */
  function decorate(state: EuchreState): void {
    const { trumps } = state;
    const winner = state.phase === 'trickDone' ? winningPlay(state.trick, trumps!).card : null;
    for (const card of stage.element.querySelectorAll<HTMLElement>('.card')) {
      const id = card.dataset.card!;
      const left = trumps !== null && isLeftBower(id, trumps) && !card.classList.contains('is-down') && !card.dataset.pile!.startsWith('away');
      card.classList.toggle('euchre-left', left);
      if (left) {
        card.dataset.mark = `${({ S: '♠', H: '♥', D: '♦', C: '♣' } as const)[trumps]} Trump`;
        card.setAttribute('aria-label', `${cardWords(id)}, a trump: the left bower, counting as ${suitWord(trumps).toLowerCase()}`);
      }
      card.classList.toggle('euchre-winner', id === winner);
    }
  }

  function dimUnplayable(state: EuchreState): void {
    const legal = new Set(legalCards(state.hands[0]!, state.trick[0]?.card, state.trumps!));
    stage.dim(state.hands[0]!.filter((card) => !legal.has(card)));
  }

  context.chrome.setActions([]);
  void match.start();
  return {
    snapshot: () => match.snapshot(),
    leave: () => {
      const left = match.leave();
      // A game that has been decided is not one that was abandoned.
      if (left && isDecided(match.state.score)) return { ...left, ending: match.state.score[0] > match.state.score[1] ? 'won' : 'natural' };
      return left;
    },
    unmount: () => {
      disposed = true;
      match.stop();
      stage.dispose();
    },
  };
}

export const game: GameModule<EuchreState> = { manifest, engine: euchreEngine, mount };
