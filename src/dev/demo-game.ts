// A toy game against three computer players, built from the shared parts. Read `mountDemo` before
// starting Cribbage or Euchre: it is the pattern. Not part of the app.
import type { GameContext, MountedGame } from '../contracts/game';
import type { CardId } from '../engine/cards';
import type { Pile } from '../engine/solitaire';
import type { TableLayout, TableSpace } from '../table/layout';
import { TableMatch } from '../table/match';
import { createPrompt, createScoreboard, createSeat } from '../table/seats';
import type { Seat } from '../table/seats';
import { CardStage } from '../table/stage';
import { demoEngine, SEATS, viewFor } from './demo-engine';
import type { DemoState, DemoView, SeatId } from './demo-engine';

const NAMES: Record<SeatId, string> = { south: 'You', west: 'Walter', north: 'Nora', east: 'Edith' };

/** Card units: the table is 9 cards wide in landscape, 6 in portrait. */
function layout(space: TableSpace): TableLayout {
  const wide = space.orientation === 'landscape';
  const width = wide ? 9 : 6;
  const mid = width / 2;
  const centre = wide ? 1.32 : 2.1;
  const backs = { direction: 'right', up: 0.2, down: 0.2 } as const;
  return {
    width,
    height: wide ? 3.7 : 5.6,
    maxCardWidth: 130,
    piles: [
      { id: 'south', label: 'Your hand', x: mid, bottom: 0.02, centred: true, fan: { direction: 'right', up: 1.06, down: 1.06 } },
      { id: 'west', label: 'Walter’s hand', x: 0.8, y: centre + 0.1, centred: true, scale: 0.6, fan: backs },
      { id: 'north', label: 'Nora’s hand', x: mid, y: 0.02, centred: true, scale: 0.6, fan: backs },
      { id: 'east', label: 'Edith’s hand', x: width - 0.8, y: centre + 0.1, centred: true, scale: 0.6, fan: backs },
      { id: 'play-south', label: 'Your card', x: mid - 0.5, y: centre + 0.2, layer: 1 },
      { id: 'play-west', label: 'Walter’s card', x: mid - 1.6, y: centre, layer: 1 },
      { id: 'play-north', label: 'Nora’s card', x: mid - 0.5, y: centre - 0.3 },
      { id: 'play-east', label: 'Edith’s card', x: mid + 0.6, y: centre, layer: 1 },
      { id: 'taken', label: 'Finished tricks', x: mid - 0.5, y: centre - 0.6, hidden: true },
    ],
    pins: [
      { id: 'west', x: 0.95, y: centre - 0.14 },
      { id: 'north', x: mid + (wide ? 1.9 : 1.6), y: 0.3 },
      { id: 'east', x: width - 0.95, y: centre - 0.14 },
      { id: 'prompt', x: mid, bottom: 1.2 },
      { id: 'score', x: wide ? 1.2 : 1.15, y: 0.24 },
    ],
  };
}

function pilesOf(state: DemoState, taken: CardId[]): Pile[] {
  return [
    ...SEATS.map((seat) => ({ id: seat, cards: state.hands[seat].map((id) => ({ id, faceUp: seat === 'south' })) })),
    ...SEATS.map((seat) => ({ id: `play-${seat}`, cards: state.trick.filter((p) => p.seat === seat).map((p) => ({ id: p.card, faceUp: true })) })),
    { id: 'taken', cards: taken.map((id) => ({ id, faceUp: true })) },
  ];
}

/** An AI sees a view, never the state. */
function chooseCard(view: DemoView): CardId {
  return view.hand[view.trick.length % view.hand.length]!;
}

export function mountDemo(context: GameContext<DemoState>): MountedGame<DemoState> {
  const taken: CardId[] = [];
  const match: TableMatch<DemoState> = new TableMatch({
    engine: demoEngine,
    context,
    next(state) {
      if (state.trick.length === 4) return { choose: () => 'clear', pause: 'read' };
      if (state.turn === 'south') return 'player';
      return { choose: () => `${state.turn}:${chooseCard(viewFor(state, state.turn))}` };
    },
    async show(state, { move, before }) {
      for (const seat of ['west', 'north', 'east'] as const) seats[seat].setActive(state.turn === seat && state.trick.length < 4);
      prompt.set(state.trick.length === 4 ? '' : state.turn === 'south' ? 'Your turn: play a card' : `${NAMES[state.turn]} is thinking`);
      score.set('you', state.won.south);
      score.set('them', state.won.west + state.won.north + state.won.east);
      if (move === 'clear' && before) {
        taken.push(...before.trick.map((p) => p.card));
        const winner = SEATS.find((seat) => state.won[seat] > before.won[seat])!;
        if (winner !== 'south') seats[winner].say('That’s mine', 1500);
      }
      const piles = pilesOf(state, taken);
      if (move === null && !context.game.resume) await stage.deal(piles, 'taken', 40);
      else await stage.show(piles, { animate: move !== null });
    },
    report: (state) => ({ summary: [`${state.won.south} tricks`], measures: { tricks: state.won.south } }),
  });

  const stage = new CardStage(context.root, {
    layout,
    settings: context.settings,
    reducedMotion: () => context.platform.reducedMotion(),
    handlers: {
      tap: (at) => {
        const card = at.pile === 'south' ? match.state.hands.south[at.index] : undefined;
        if (!card) return;
        if (!match.awaitingPlayer) return context.ui.toast('Wait for your turn.', { tone: 'refuse' });
        match.play(`south:${card}`);
      },
    },
  });
  const seat = (id: SeatId, bubble: 'below' | 'left' | 'right'): Seat => {
    const made = createSeat({ name: NAMES[id], bubble });
    stage.pin(id, made.element);
    return made;
  };
  const seats = { west: seat('west', 'right'), north: seat('north', 'below'), east: seat('east', 'left') };
  seats.north.setBadges(['Dealer']);
  const prompt = createPrompt();
  stage.pin('prompt', prompt.element);
  const score = createScoreboard([{ id: 'you', label: 'You' }, { id: 'them', label: 'Them' }]);
  stage.pin('score', score.element);

  context.chrome.setActions([]);
  void match.start();
  return {
    snapshot: () => match.snapshot(),
    leave: () => match.leave(),
    unmount: () => {
      match.stop();
      stage.dispose();
    },
  };
}
