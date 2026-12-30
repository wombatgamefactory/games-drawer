// The pegging board: three streets of forty holes and the winning hole, a lane and two pegs a side.
// Your pegs are round and the computer's are square, so colour is never the only difference.
import { el } from '../../ui/dom';
import type { BySeat, Seat } from './engine/cribbage';
import { SEATS, TARGET } from './engine/cribbage';

const SVG = 'http://www.w3.org/2000/svg';
const GROUP_GAP = 0.7;
const STREET_LENGTH = 39 + 7 * GROUP_GAP;
/** Room before the first hole for the two starting holes, and after the last for the winning one. */
const BEFORE = 3.1;
const AFTER = 2.3;

export interface Board {
  element: HTMLElement;
  /** `upright` runs the streets from bottom to top. */
  size(width: number, height: number, upright: boolean): void;
  /** `ms` is how long a peg takes to travel; 0 to jump. */
  set(score: BySeat<number>, back: BySeat<number>, ms: number): void;
  dispose(): void;
}

interface Point {
  x: number;
  y: number;
}

function shape(tag: string, attributes: Record<string, string | number>): SVGElement {
  const node = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
  return node;
}

export function createBoard(): Board {
  const scores = {} as Record<Seat, HTMLElement>;
  const chip = (seat: Seat, name: string) => {
    scores[seat] = el('span', { class: 'cribbage-score-value', text: '0' });
    return el(
      'div',
      { class: `cribbage-score cribbage-of-${seat}` },
      el('span', { class: 'cribbage-score-mark', 'aria-hidden': 'true' }),
      el('span', { class: 'cribbage-score-name', text: name }),
      scores[seat],
    );
  };
  const svg = shape('svg', { class: 'cribbage-holes', 'aria-hidden': 'true' }) as SVGSVGElement;
  const header = el('div', { class: 'cribbage-scores' }, chip('player', 'You'), chip('opponent', 'Computer'));
  const element = el('div', { class: 'cribbage-board', role: 'img' }, header, svg as unknown as HTMLElement);

  // Each side's two pegs, by the hole each stands in: 0 and -1 are the starting holes.
  const holes: BySeat<[number, number]> = { player: [0, -1], opponent: [0, -1] };
  const pegs = {} as Record<Seat, [SVGElement, SVGElement]>;
  let at: (seat: Seat, hole: number) => Point = () => ({ x: 0, y: 0 });
  let drawn = '';

  const place = (seat: Seat, i: 0 | 1): void => {
    const p = at(seat, holes[seat][i]);
    pegs[seat]?.[i].style.setProperty('transform', `translate(${p.x}px, ${p.y}px)`);
    pegs[seat]?.[i].setAttribute('data-hole', String(holes[seat][i]));
  };

  const draw = (width: number, height: number, upright: boolean): void => {
    const length = upright ? height : width;
    const across = upright ? width : height;
    const step = length / (BEFORE + STREET_LENGTH + AFTER);
    const street = across / 3;
    const lane = Math.min(20, street * 0.4);
    const radius = Math.max(1.6, Math.min(4.2, step * 0.27));
    const peg = Math.max(3.5, Math.min(9.5, step * 0.62, lane * 0.56));

    const point = (u: number, v: number): Point => {
      const along = (u + BEFORE) * step;
      // Upright, the start is bottom left; lying down, top left.
      return upright ? { x: v, y: height - along } : { x: along, y: v };
    };
    const lanes = (streetNo: number, seat: Seat): number => street * (streetNo + 0.5) + (seat === 'player' ? -lane / 2 : lane / 2);
    at = (seat, hole) => {
      if (hole <= 0) return point(hole === 0 ? -1.2 : -2.5, lanes(0, seat));
      if (hole >= TARGET) return point(STREET_LENGTH + 1.4, street * 2.5);
      const streetNo = Math.floor((hole - 1) / 40);
      const i = (hole - 1) % 40;
      const along = i + Math.floor(i / 5) * GROUP_GAP;
      // The middle street runs back the other way.
      return point(streetNo === 1 ? STREET_LENGTH - along : along, lanes(streetNo, seat));
    };

    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.setAttribute('width', String(width));
    svg.setAttribute('height', String(height));
    svg.replaceChildren();
    for (let streetNo = 0; streetNo < 3; streetNo++) {
      const thick = lane + peg * 2 + 3;
      // The first street takes in the two starting holes, without its rounded end leaving the board.
      const start = streetNo === 0 ? Math.min(-0.6, Math.max(-2.6, thick / (2 * step) - BEFORE)) : -0.6;
      const a = point(start, street * (streetNo + 0.5));
      const b = point(STREET_LENGTH + 0.6, street * (streetNo + 0.5));
      svg.append(shape('line', { class: 'cribbage-street', x1: a.x, y1: a.y, x2: b.x, y2: b.y, 'stroke-width': thick }));
    }
    // The skunk line: past hole 90.
    const past = 9 * 1 + GROUP_GAP * 1.5;
    const from = point(past, street * 2);
    const to = point(past, street * 3);
    svg.append(shape('line', { class: 'cribbage-skunk', x1: from.x, y1: from.y, x2: to.x, y2: to.y }));
    const label = point(past, street * 2 + (upright ? 9 : 8));
    const s = shape('text', { class: 'cribbage-mark', x: label.x + (upright ? 0 : 10), y: label.y + (upright ? -5 : 0) });
    s.textContent = 'S';
    if (street > 44) svg.append(s);

    for (const seat of SEATS) {
      for (let hole = -1; hole < TARGET; hole++) {
        const p = at(seat, hole);
        svg.append(shape('circle', { class: 'cribbage-hole', cx: p.x, cy: p.y, r: radius }));
      }
    }
    const win = at('player', TARGET);
    svg.append(shape('circle', { class: 'cribbage-hole cribbage-win', cx: win.x, cy: win.y, r: radius * 1.9 }));

    for (const seat of SEATS) {
      pegs[seat] = ([0, 1] as const).map(() => {
        const g = shape('g', { class: `cribbage-peg cribbage-of-${seat}` });
        g.append(
          seat === 'player'
            ? shape('circle', { r: peg })
            : shape('rect', { x: -peg * 0.9, y: -peg * 0.9, width: peg * 1.8, height: peg * 1.8, rx: 2 }),
          shape('circle', { class: 'cribbage-peg-top', r: peg * 0.3 }),
        );
        svg.append(g);
        return g;
      }) as [SVGElement, SVGElement];
      place(seat, 0);
      place(seat, 1);
    }
  };

  /** The peg travels hole by hole, as a hand would move it. */
  const travel = (seat: Seat, i: 0 | 1, to: number, ms: number): void => {
    const from = holes[seat][i];
    holes[seat][i] = to;
    place(seat, i);
    if (ms <= 0 || to <= from) return;
    const frames: Keyframe[] = [];
    for (let hole = from; hole <= to; hole++) {
      const p = at(seat, hole);
      frames.push({ transform: `translate(${p.x}px, ${p.y}px)` });
    }
    pegs[seat]?.[i].animate(frames, { duration: Math.min(ms, 120 + 70 * (to - from)), easing: 'ease-in-out' });
  };

  return {
    element,
    size(width, height, upright) {
      const key = `${width}x${height}${upright}`;
      if (key === drawn) return;
      drawn = key;
      element.classList.toggle('is-upright', upright);
      element.style.width = `${width}px`;
      element.style.height = `${height}px`;
      const style = getComputedStyle(element);
      const inset = parseFloat(style.paddingLeft) * 2 + parseFloat(style.borderLeftWidth) * 2;
      draw(width - inset, height - inset - header.offsetHeight, upright);
    },
    set(score, back, ms) {
      for (const seat of SEATS) {
        scores[seat].textContent = String(score[seat]);
        element.dataset[seat] = String(score[seat]);
        const front = score[seat];
        const rear = front === 0 ? -1 : back[seat];
        const [a, b] = holes[seat];
        if ((a === front && b === rear) || (b === front && a === rear)) continue;
        if (a === rear) travel(seat, 1, front, ms);
        else if (b === rear) travel(seat, 0, front, ms);
        else {
          holes[seat] = [front, rear];
          place(seat, 0);
          place(seat, 1);
        }
      }
      element.setAttribute('aria-label', `Pegging board. You have ${score.player}, the computer has ${score.opponent}, first to ${TARGET}.`);
    },
    dispose() {
      element.remove();
    },
  };
}
