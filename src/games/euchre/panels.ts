// The two boards that are always on view, and the panel on the table for bidding, throwing away and the end
// of a hand.
import { suitSvg } from '../../cards/face';
import { cardWords, suitWord } from '../../engine/cards';
import type { CardId, Suit } from '../../engine/cards';
import { button } from '../../ui/components';
import { el } from '../../ui/dom';
import { SUIT_ORDER } from './engine/cards';
import { isDecided, nextSeat, partnerOf, sittingOut, WINNING_SCORE } from './engine/euchre';
import type { EuchreState } from './engine/euchre';
import { handWords, NAMES } from './words';

/** Score and tricks on the left; trumps, caller, dealer and lead on the right. */
export function createBoards(): { elements: HTMLElement[]; set(state: EuchreState): void } {
  const cell = () => el('td', { text: '0' });
  const game = [cell(), cell()];
  const tricks = [cell(), cell()];
  const row = (label: string, cells: HTMLElement[]) => el('tr', {}, el('th', { scope: 'row', text: label }), ...cells);
  const score = el(
    'table',
    { class: 'euchre-board euchre-score', 'aria-label': `Score: first to ${WINNING_SCORE}` },
    el('thead', {}, el('tr', {}, el('td'), el('th', { scope: 'col', text: 'Us' }), el('th', { scope: 'col', text: 'Them' }))),
    el('tbody', {}, row('Game', game), row('Tricks', tricks)),
  );
  const trumps = el('div', { class: 'euchre-trumps' });
  const caller = el('div', { class: 'euchre-caller' });
  const dealer = el('div', {});
  const leads = el('div', {});
  const call = el('div', { class: 'euchre-board euchre-call' }, trumps, caller, dealer, leads);
  let shown: Suit | null | undefined;

  return {
    elements: [score, call],
    set(state) {
      for (const side of [0, 1] as const) {
        game[side]!.textContent = String(state.score[side]);
        tricks[side]!.textContent = String(state.tricks[side]);
      }
      if (shown !== state.trumps) {
        shown = state.trumps;
        trumps.replaceChildren();
        if (shown) trumps.append(el('span', { class: 'euchre-suit', html: suitSvg(shown) }), el('span', { text: `${suitWord(shown)} are trumps` }));
        else trumps.append(el('span', { class: 'euchre-none', text: 'No trumps yet' }));
      }
      caller.textContent =
        state.maker === null ? '' : `${NAMES[state.maker]} called${state.alone ? ', alone' : ''}`;
      dealer.textContent = `Dealer: ${NAMES[state.dealer]}`;
      // While bidding this is who will lead unless someone goes alone (E18, E19).
      const bidding = state.phase === 'bid1' || state.phase === 'bid2' || state.phase === 'discard';
      leads.textContent = bidding ? `First lead: ${NAMES[nextSeat(state.alone ? state.maker! : state.dealer)]}` : `Led by: ${NAMES[state.leader]}`;
      if (state.phase === 'handDone' && state.last?.kind === 'thrown') leads.textContent = 'Thrown in';
    },
  };
}

export interface PanelActions {
  play(move: string): void;
}

const panel = (kind: string, title: string, ...children: (Node | null)[]): HTMLElement =>
  el('section', { class: `euchre-panel euchre-panel-${kind}`, 'aria-label': title }, el('h2', { text: title }), ...children);

const line = (text: string): HTMLElement => el('p', { text });
const row = (...buttons: HTMLElement[]): HTMLElement => el('div', { class: 'euchre-buttons' }, ...buttons);
/** The three suits, side by side and the same width. */
const suitRow = (...buttons: HTMLElement[]): HTMLElement => el('div', { class: 'euchre-buttons euchre-suits' }, ...buttons);

function suitButton(suit: Suit, label: string, id: string, onPress: () => void): HTMLButtonElement {
  const b = button({ label, id, onPress });
  b.prepend(el('span', { class: 'euchre-suit', html: suitSvg(suit) }));
  return b;
}

export function biddingPanel(state: EuchreState, actions: PanelActions): HTMLElement {
  const me = 0;
  const say = (move: string) => () => actions.play(`south:${move}`);
  const up = state.upcard[1] as Suit;
  if (state.phase === 'bid1') {
    const suit = suitWord(up);
    const card = cardWords(state.upcard);
    if (me === partnerOf(state.dealer)) {
      return panel(
        'bid',
        `Take ${suit.toLowerCase()} as trumps?`,
        line(`Your partner dealt, so you can only take ${suit.toLowerCase()} by playing alone. Partner then sits out.`),
        row(
          button({ label: 'Pass', id: 'pass', look: 'primary', onPress: say('pass') }),
          button({ label: 'Turn it down (play alone)', id: 'alone', onPress: say('alone') }),
        ),
      );
    }
    const dealing = state.dealer === me;
    const verb = dealing ? 'Pick it up' : 'Order it up';
    return panel(
      'bid',
      `Take ${suit.toLowerCase()} as trumps?`,
      line(dealing ? `You take the ${card} and throw one card away.` : `${NAMES[state.dealer]} dealt, and would take the ${card}.`),
      row(
        button({ label: verb, id: 'order', look: 'primary', onPress: say('order') }),
        button({ label: 'Pass', id: 'pass', onPress: say('pass') }),
      ),
      row(button({ label: `${verb} and play alone`, id: 'alone', onPress: say('alone') })),
    );
  }
  const others = SUIT_ORDER.filter((suit) => suit !== up);
  return panel(
    'bid',
    `${suitWord(up)} turned down. Name trumps?`,
    suitRow(...others.map((suit) => suitButton(suit, suitWord(suit), `call-${suit}`, say(`call:${suit}`)))),
    el('p', { class: 'euchre-or', text: 'Or play alone, without your partner:' }),
    suitRow(...others.map((suit) => suitButton(suit, `${suitWord(suit)} alone`, `call-${suit}-alone`, say(`call:${suit}:alone`)))),
    row(button({ label: 'Pass', id: 'pass', look: 'primary', onPress: say('pass') })),
  );
}

export function discardPanel(state: EuchreState, chosen: CardId | null, actions: PanelActions): HTMLElement {
  const picked = cardWords(state.upcard);
  const alone = sittingOut(state) === 2 ? ' You’re playing alone.' : '';
  return panel(
    'discard',
    'Throw one card away',
    line(`You picked up the ${picked}.${alone} Tap the card you don’t want.`),
    chosen
      ? row(button({ label: `Throw away the ${cardWords(chosen)}`, id: 'discard', look: 'primary', onPress: () => actions.play(`south:discard:${chosen}`) }))
      : null,
  );
}

export function handPanel(state: EuchreState, actions: PanelActions): HTMLElement {
  const { title, lines } = handWords(state);
  return panel(
    'hand',
    title,
    ...lines.map(line),
    row(button({ label: isDecided(state.score) ? 'See the result' : 'Deal the next hand', id: 'next', look: 'primary', onPress: () => actions.play('next') })),
  );
}
