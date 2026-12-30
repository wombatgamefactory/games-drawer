// The card table. Every game with cards uses one CardStage: give it a layout and a list of piles, and
// it draws the cards, moves them smoothly whenever the piles change, and turns touches into taps and
// drags. It knows nothing about rules. Solitaires get one through defineSolitaire; Cribbage and Euchre
// make their own (src/dev/demo.ts is a worked example).
import { cardBackUrl, cardFaceSvg, SUIT_PATHS } from '../cards/face';
import type { SettingsReader } from '../contracts/settings';
import { cardWords } from '../engine/cards';
import type { CardId } from '../engine/cards';
import type { Grab, Pile, Spot } from '../engine/solitaire';
import { el } from '../ui/dom';
import { describeSpace, solveLayout } from './layout';
import type { SolvedLayout, TableLayout, TableSpace } from './layout';

/** Milliseconds for one card to move. */
export const MOVE_MS = { relaxed: 430, normal: 280, quick: 150 } as const;
/** How far a finger may wander and still be tapping. */
const DRAG_STARTS_AT = 9;

/** What the stage asks of the game when it is touched. All optional: leave out `grab` for no dragging. */
export interface StageHandlers {
  /** A tap on a card, or on an empty place (index -1). */
  tap?(at: Spot): void;
  /** May these cards be dragged? A reason is passed to `refused`. */
  grab?(at: Spot): Grab;
  /** Piles to light up while these cards are dragged. */
  dropPiles?(at: Spot): { pile: string; also?: string[] }[];
  /** Cards were let go over a legal pile. */
  drop?(at: Spot, pile: string): void;
  /** Dropped somewhere they can't go, or a card that can't be picked up was dragged. */
  refused?(at: Spot, pile: string | null, reason: string | null): void;
}

export interface ShowOptions {
  /** Default true. */
  animate?: boolean;
  /** Milliseconds between one card setting off and the next. Default: only cards that turn over. */
  stagger?: number;
}

interface CardNode {
  id: CardId;
  element: HTMLElement;
  inner: HTMLElement;
  faceUp: boolean;
  /** Where it is meant to be, as a CSS transform. */
  home: string;
  z: number;
  pile: string;
  index: number;
  /** Counts moves, so that a late timer can tell it has been overtaken. */
  trip: number;
}

export class CardStage {
  readonly element: HTMLElement;
  private readonly nodes = new Map<CardId, CardNode>();
  private readonly slots = new Map<string, HTMLElement>();
  private readonly pinned = new Map<string, HTMLElement>();
  /** Words given by `setText`, which take the place of the layout's. */
  private readonly texts = new Map<string, string>();
  private piles: Pile[] = [];
  /** Piles that act when tapped, with the words for each. */
  private presses = new Map<string, string>();
  private solved: SolvedLayout | null = null;
  private readonly observer: ResizeObserver;
  private drag: Drag | null = null;
  private readonly timers = new Set<number>();
  private disposed = false;

  constructor(
    root: HTMLElement,
    private readonly options: {
      layout(space: TableSpace): TableLayout;
      handlers?: StageHandlers;
      settings: SettingsReader;
      reducedMotion(): boolean;
    },
  ) {
    installCardBack();
    this.element = el('div', { class: 'stage', role: 'group', 'aria-label': 'Card table' });
    root.append(this.element);
    this.observer = new ResizeObserver(() => {
      if (this.piles.length > 0 || this.solved) this.relayout();
    });
    this.observer.observe(this.element);
    this.listen();
  }

  /** How long one card takes to move, following the speed setting and reduced motion. */
  get moveMs(): number {
    return this.options.reducedMotion() ? 0 : MOVE_MS[this.options.settings.get('speed')];
  }

  /** Card size and pile positions as last drawn. */
  get layout(): SolvedLayout | null {
    return this.solved;
  }

  /** Draw this position. Resolves when everything has stopped moving. */
  show(piles: Pile[], options: ShowOptions = {}): Promise<void> {
    this.piles = piles;
    return this.draw(options.animate !== false, options.stagger);
  }

  /** Draw the position with every card in one pile first, then deal it out. */
  async deal(piles: Pile[], from: string, stagger = 26): Promise<void> {
    const all = piles.flatMap((pile) => pile.cards.map((card) => ({ ...card, faceUp: false })));
    await this.show(
      piles.map((pile) => ({ id: pile.id, cards: pile.id === from ? all.reverse() : [] })),
      { animate: false },
    );
    // Lets the browser paint the starting position, so that there is something to move from.
    void this.element.offsetWidth;
    await this.show(piles, { stagger });
  }

  /** Keep an element at one of the layout's pins. Removed with the stage. */
  pin(id: string, element: HTMLElement): void {
    element.classList.add('pinned');
    this.pinned.set(id, element);
    this.element.append(element);
    this.placePins();
  }

  /** Change the words of one of the layout's labels. */
  setText(id: string, text: string): void {
    this.texts.set(id, text);
    const span = this.slots.get(id)?.firstElementChild;
    if (span && span.textContent !== text) span.textContent = text;
  }

  /** Put a class of the game's own on exactly these cards, taking it off any others. */
  flag(className: string, cards: readonly CardId[] = []): void {
    this.mark(className, cards);
  }

  /** Raise and ring these cards, as chosen. Pass nothing to clear. */
  select(cards: readonly CardId[] = []): void {
    this.mark('is-selected', cards);
  }

  /** Ring the places a card may go. */
  showTargets(piles: readonly string[] = []): void {
    this.markPiles('is-target', piles);
  }

  /** Light up a suggestion until the next touch. `also` are further places that would do as well. */
  showHint(cards: readonly CardId[], pile?: string, also: readonly string[] = []): void {
    // Taken off first, so that the pulse starts afresh even when the same card is suggested twice running.
    this.mark('is-hint', []);
    this.markPiles('is-hint-target', []);
    if (cards.length === 0 && !pile) return;
    void this.element.offsetWidth;
    this.mark('is-hint', cards);
    this.markPiles('is-hint-target', pile ? [pile, ...also] : [...also]);
  }

  /** Grey out cards that can't be played now. They can still be tapped, so that the game can say why. */
  dim(cards: readonly CardId[] = []): void {
    this.mark('is-dim', cards);
  }

  clearMarks(): void {
    this.select();
    this.showTargets();
    this.showHint([]);
  }

  /** A small shake: "no". */
  shake(cards: readonly CardId[]): void {
    if (this.moveMs === 0) return;
    for (const id of cards) {
      this.nodes.get(id)?.inner.animate(
        [0, -5, 5, -4, 3, 0].map((x) => ({ transform: `translateX(${x}px)` })),
        { duration: 320, easing: 'ease-out' },
      );
    }
  }

  /** A quiet flourish for a win: each card lifts and settles in turn. */
  async celebrate(): Promise<void> {
    if (this.moveMs === 0) return;
    const visible = [...this.nodes.values()].filter((node) => !node.element.classList.contains('is-buried'));
    await Promise.all(
      visible.map((node, i) =>
        node.inner
          .animate(
            [
              { transform: 'translateY(0) rotate(0)' },
              { transform: `translateY(-26px) rotate(${i % 2 ? 4 : -4}deg)`, offset: 0.4 },
              { transform: 'translateY(0) rotate(0)' },
            ],
            { duration: 800, delay: i * 90, easing: 'cubic-bezier(.3,.7,.3,1)' },
          )
          .finished.catch(() => undefined),
      ),
    );
  }

  dispose(): void {
    this.disposed = true;
    this.observer.disconnect();
    for (const timer of this.timers) window.clearTimeout(timer);
    this.element.remove();
  }

  // ---------- drawing ----------

  private relayout(): void {
    if (this.disposed) return;
    this.cancelDrag();
    void this.draw(false);
  }

  private later(ms: number, work: () => void): void {
    const timer = window.setTimeout(() => {
      this.timers.delete(timer);
      if (!this.disposed) work();
    }, ms);
    this.timers.add(timer);
  }

  private node(id: CardId): CardNode {
    const held = this.nodes.get(id);
    if (held) return held;
    const inner = el('div', { class: 'card-in' });
    const element = el('div', { class: 'card is-down', 'data-card': id }, inner);
    this.element.append(element);
    const node: CardNode = { id, element, inner, faceUp: false, home: '', z: 0, pile: '', index: 0, trip: 0 };
    this.nodes.set(id, node);
    return node;
  }

  private dress(node: CardNode): void {
    if (node.faceUp && !node.inner.firstChild) node.inner.innerHTML = cardFaceSvg(node.id);
    node.element.classList.toggle('is-down', !node.faceUp);
    this.reach(node);
  }

  /** What a keyboard or VoiceOver is told: the card, or what the pile does. */
  private reach(node: CardNode): void {
    const press = !node.faceUp && node.index === this.cardsIn(node.pile).length - 1 ? this.presses.get(node.pile) : undefined;
    node.element.setAttribute('aria-label', node.faceUp ? cardWords(node.id) : (press ?? 'Face-down card'));
    // A face-down card that does nothing is passed over, not read out card after card.
    if (node.faceUp || press) {
      node.element.setAttribute('tabindex', '0');
      node.element.setAttribute('role', 'button');
      node.element.removeAttribute('aria-hidden');
    } else {
      node.element.removeAttribute('tabindex');
      node.element.removeAttribute('role');
      node.element.setAttribute('aria-hidden', 'true');
    }
  }

  private findPresses(): void {
    const uppermost = new Map<string, { pile: string; layer: number }>();
    for (const [id, { place }] of this.solved!.piles) {
      if (!place.press || this.cardsIn(id).length === 0) continue;
      const layer = place.layer ?? 0;
      if (layer >= (uppermost.get(place.press)?.layer ?? -1)) uppermost.set(place.press, { pile: id, layer });
    }
    this.presses = new Map([...uppermost].map(([words, { pile }]) => [pile, words]));
  }

  /** Empty places and buttons written on the table can be reached by keyboard too. */
  private reachSlots(): void {
    for (const [id, slot] of this.slots) {
      const label = this.solved!.labels.get(id)?.label;
      if (label ? label.button : this.cardsIn(id).length === 0) slot.setAttribute('tabindex', '0');
      else slot.removeAttribute('tabindex');
    }
  }

  private async draw(animate: boolean, stagger?: number): Promise<void> {
    const width = this.element.clientWidth;
    const height = this.element.clientHeight;
    if (width === 0 || height === 0) return;
    const solved = solveLayout(this.options.layout(describeSpace(width, height)), this.piles, { width, height });
    this.solved = solved;
    this.element.style.setProperty('--card-w', `${solved.cardWidth}px`);
    this.element.style.setProperty('--card-h', `${solved.cardHeight}px`);
    this.placeSlots();
    this.placeLabels();
    this.placePins();
    this.findPresses();
    this.reachSlots();

    const duration = animate ? this.moveMs : 0;
    const present = new Set<CardId>();
    let order = 0;
    let longest = 0;
    for (const card of solved.cards) {
      present.add(card.id);
      const node = this.node(card.id);
      const home = `translate3d(${card.x.toFixed(2)}px, ${card.y.toFixed(2)}px, 0)${card.scale === 1 ? '' : ` scale(${card.scale})`}`;
      const moved = node.home !== home;
      const turned = node.faceUp !== card.faceUp;
      const { element } = node;
      node.pile = card.pile;
      node.index = card.index;
      element.dataset.pile = card.pile;
      element.dataset.index = String(card.index);
      // Handy for tests: [data-pile="c3"][data-top]
      element.toggleAttribute('data-top', card.index === this.cardsIn(card.pile).length - 1);
      element.classList.toggle('is-buried', card.buried);
      element.classList.toggle('is-gone', card.hidden);
      element.classList.remove('is-lifted');

      const delay = duration === 0 ? 0 : stagger !== undefined ? (moved || turned ? stagger * order : 0) : turned && moved ? 70 * order : 0;
      if (moved || turned) order++;
      if (moved) {
        const trip = ++node.trip;
        node.home = home;
        if (duration > 0) {
          element.style.transition = `transform ${duration}ms cubic-bezier(.25,.75,.3,1) ${delay}ms, opacity ${duration}ms ease ${delay}ms`;
          element.style.zIndex = String(1000 + card.z);
          this.later(delay + duration + 20, () => {
            if (node.trip !== trip) return;
            element.style.zIndex = String(node.z);
            element.style.transition = '';
          });
          longest = Math.max(longest, delay + duration);
        } else {
          element.style.transition = '';
          element.style.zIndex = String(card.z);
        }
        element.style.transform = home;
      } else if (node.z !== card.z && Number(element.style.zIndex) < 1000) {
        element.style.zIndex = String(card.z);
      }
      node.z = card.z;

      if (turned) {
        node.faceUp = card.faceUp;
        if (duration > 0) {
          node.inner.animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(0.02)', offset: 0.5 }, { transform: 'scaleX(1)' }], {
            duration,
            delay,
            easing: 'linear',
          });
          this.later(delay + duration / 2, () => this.dress(node));
          longest = Math.max(longest, delay + duration);
        } else this.dress(node);
      } else if (!element.hasAttribute('aria-label')) this.dress(node);
      else this.reach(node);
    }
    for (const [id, node] of this.nodes) {
      if (present.has(id)) continue;
      node.element.remove();
      this.nodes.delete(id);
    }
    if (longest > 0) {
      await new Promise<void>((resolve) => {
        window.setTimeout(resolve, longest + 20);
      });
    }
  }

  private placeSlots(): void {
    const wanted = new Set<string>();
    for (const [id, pile] of this.solved!.piles) {
      const { place } = pile;
      if (place.slot === 'none' || place.slot === undefined) continue;
      wanted.add(id);
      let slot = this.slots.get(id);
      if (!slot) {
        slot = el('div', { class: 'slot', 'data-pile': id, 'aria-label': place.label, role: 'button' });
        if (typeof place.slot === 'object' && 'suit' in place.slot) {
          slot.innerHTML = `<svg viewBox="-14 -14 28 28" aria-hidden="true"><path d="${SUIT_PATHS[place.slot.suit]}"/></svg>`;
        } else if (typeof place.slot === 'object') {
          slot.append(el('span', { text: place.slot.text }));
        } else if (place.slot === 'again') {
          slot.innerHTML = '<svg class="slot-again" viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12a7 7 0 1 1-2.3-5.2M19.2 3.8v4h-4"/></svg>';
        }
        this.slots.set(id, slot);
        this.element.prepend(slot);
      }
      slot.style.transform = `translate3d(${pile.x}px, ${pile.y}px, 0)${pile.scale === 1 ? '' : ` scale(${pile.scale})`}`;
    }
    for (const [id, slot] of this.slots) {
      if (wanted.has(id) || this.solved!.labels.has(id)) continue;
      slot.remove();
      this.slots.delete(id);
    }
  }

  private placeLabels(): void {
    for (const [id, { label, x, y }] of this.solved!.labels) {
      let element = this.slots.get(id);
      if (!element) {
        element = el('div', { class: 'slot is-label', 'data-pile': id }, el('span'));
        this.slots.set(id, element);
        this.element.prepend(element);
      }
      const text = this.texts.get(id) ?? label.text;
      const span = element.firstElementChild!;
      if (span.textContent !== text) span.textContent = text;
      if (label.button) {
        element.setAttribute('role', 'button');
        element.setAttribute('aria-label', text);
      } else {
        element.removeAttribute('role');
        element.removeAttribute('aria-label');
      }
      element.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    }
  }

  private placePins(): void {
    for (const [id, element] of this.pinned) {
      const at = this.solved?.pins.get(id);
      element.hidden = !at;
      if (at) element.style.transform = `translate(${at.x}px, ${at.y}px) translate(-50%, -50%)`;
    }
  }

  private mark(className: string, cards: readonly CardId[]): void {
    const wanted = new Set(cards);
    for (const [id, node] of this.nodes) node.element.classList.toggle(className, wanted.has(id));
  }

  /** Marks the top card of each pile, or its empty place. */
  private markPiles(className: string, piles: readonly string[]): void {
    const wanted = new Set(piles);
    for (const [id, slot] of this.slots) slot.classList.toggle(className, wanted.has(id) && this.cardsIn(id).length === 0);
    for (const node of this.nodes.values()) {
      node.element.classList.toggle(className, wanted.has(node.pile) && node.index === this.cardsIn(node.pile).length - 1);
    }
  }

  private cardsIn(pile: string): Pile['cards'] {
    return this.piles.find((p) => p.id === pile)?.cards ?? [];
  }

  // ---------- touches ----------

  private spotOf(target: EventTarget | null): Spot | null {
    if (!(target instanceof Element)) return null;
    const card = target.closest<HTMLElement>('.card');
    if (card && this.element.contains(card)) return { pile: card.dataset.pile!, index: Number(card.dataset.index) };
    const slot = target.closest<HTMLElement>('.slot');
    return slot && this.element.contains(slot) ? { pile: slot.dataset.pile!, index: -1 } : null;
  }

  private listen(): void {
    const { element } = this;
    element.addEventListener('pointerdown', (event) => {
      if (this.drag || !event.isPrimary || event.button !== 0) return;
      const at = this.spotOf(event.target);
      this.showHint([]);
      this.drag = { at, pointer: event.pointerId, x: event.clientX, y: event.clientY, cards: null, refused: false, drops: [] };
      try {
        element.setPointerCapture(event.pointerId);
      } catch {
        // The finger has already gone.
      }
    });
    element.addEventListener('pointermove', (event) => {
      const drag = this.drag;
      if (!drag || event.pointerId !== drag.pointer) return;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (!drag.cards && !drag.refused && Math.hypot(dx, dy) >= DRAG_STARTS_AT) this.beginDrag(drag);
      if (!drag.cards) return;
      for (const node of drag.cards) node.element.style.transform = `translate(${dx}px, ${dy}px) ${node.home}`;
    });
    element.addEventListener('pointerup', (event) => {
      const drag = this.drag;
      if (!drag || event.pointerId !== drag.pointer) return;
      this.drag = null;
      if (drag.cards) this.endDrag(drag, event.clientX - drag.x, event.clientY - drag.y);
      else if (!drag.refused) this.options.handlers?.tap?.(drag.at ?? { pile: '', index: -1 });
    });
    const cancel = (event: PointerEvent) => {
      if (this.drag?.pointer === event.pointerId) this.cancelDrag();
    };
    element.addEventListener('pointercancel', cancel);
    element.addEventListener('lostpointercapture', cancel);
    // Keyboards and screen readers.
    element.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      const at = this.spotOf(event.target);
      if (!at) return;
      event.preventDefault();
      this.options.handlers?.tap?.(at);
    });
    element.addEventListener('contextmenu', (event) => event.preventDefault());
  }

  private beginDrag(drag: Drag): void {
    const { handlers } = this.options;
    if (!drag.at || drag.at.index < 0 || !handlers?.grab) return;
    const grabbed = handlers.grab(drag.at);
    if (!grabbed.ok) {
      drag.refused = true;
      handlers.refused?.(drag.at, null, grabbed.reason);
      return;
    }
    const { pile, index } = drag.at;
    drag.cards = [...this.nodes.values()]
      .filter((node) => node.pile === pile && node.index >= index && node.index < index + grabbed.count)
      .sort((a, b) => a.index - b.index);
    this.select();
    drag.drops = handlers.dropPiles?.(drag.at) ?? [];
    this.showTargets(drag.drops.map((d) => d.pile));
    drag.cards.forEach((node, i) => {
      node.trip++;
      node.element.style.transition = 'none';
      node.element.style.zIndex = String(2000 + i);
      node.element.classList.add('is-lifted');
    });
  }

  private endDrag(drag: Drag, dx: number, dy: number): void {
    const { handlers } = this.options;
    const solved = this.solved;
    const lead = solved?.cards.find((card) => card.id === drag.cards![0]!.id);
    this.showTargets();
    // Forgetting where the cards belong makes the next drawing bring them back smoothly.
    for (const node of drag.cards!) node.home = '';
    if (!solved || !lead || !drag.at) {
      void this.draw(true);
      return;
    }
    const box = { x: lead.x + dx, y: lead.y + dy, right: lead.x + dx + solved.cardWidth, bottom: lead.y + dy + solved.cardHeight };
    const overlaps = [...solved.piles.entries()]
      .filter(([id, pile]) => id !== drag.at!.pile && !pile.place.hidden)
      .map(([id, pile]) => {
        const across = Math.min(box.right, pile.right) - Math.max(box.x, pile.x);
        const down = Math.min(box.bottom, pile.bottom) - Math.max(box.y, pile.y);
        return { id, area: across > 0 && down > 0 ? across * down : 0 };
      })
      .filter((o) => o.area > solved.cardWidth * solved.cardHeight * 0.06)
      .sort((a, b) => b.area - a.area);
    const legal = overlaps.find((o) => drag.drops.some((d) => d.pile === o.id || d.also?.includes(o.id)));
    if (legal) {
      handlers?.drop?.(drag.at, legal.id);
      return;
    }
    void this.draw(true);
    if (overlaps[0]) handlers?.refused?.(drag.at, overlaps[0].id, null);
  }

  private cancelDrag(): void {
    const drag = this.drag;
    this.drag = null;
    if (!drag?.cards) return;
    this.showTargets();
    for (const node of drag.cards) node.home = '';
    void this.draw(true);
  }
}

interface Drag {
  at: Spot | null;
  pointer: number;
  x: number;
  y: number;
  cards: CardNode[] | null;
  refused: boolean;
  drops: { pile: string; also?: string[] }[];
}

/** One picture shared by every card back. */
function installCardBack(): void {
  const { style } = document.documentElement;
  if (!style.getPropertyValue('--card-back')) style.setProperty('--card-back', cardBackUrl());
}
