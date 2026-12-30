// Draws a picture as a jigsaw in SVG: covered pieces are solid cream (RW17), earned ones show their
// part of the picture, and new ones can settle into place.
import { gridFor, knobsFor, piecePaths } from './engine/picture';

export interface JigsawOptions {
  photoId: string;
  round: number;
  /** Cell numbers in the order they are uncovered. */
  order: number[];
  width: number;
  height: number;
  /** Null while the picture can't be had: earned pieces are then plain green. */
  src: string | null;
  count: number;
  label: string;
}

export interface Jigsaw {
  element: SVGSVGElement;
  /** Uncover the next piece, settling it into place if `animate`. */
  add(animate: boolean): void;
  /** Uncover up to `count` pieces at once. */
  showUpTo(count: number): void;
  readonly count: number;
}

const SVG = 'http://www.w3.org/2000/svg';
/** The cream mount round the picture, in drawing units. */
const MOUNT = 18;
let serial = 0;

function make<K extends keyof SVGElementTagNameMap>(tag: K, attributes: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const element = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
  return element;
}

export function jigsaw(options: JigsawOptions): Jigsaw {
  const { width, height, src, order } = options;
  // Drawn 1000 units along the longer side.
  const w = width >= height ? 1000 : Math.round((1000 * width) / height);
  const h = width >= height ? Math.round((1000 * height) / width) : 1000;
  const grid = gridFor(width, height);
  const paths = piecePaths(w, h, grid, knobsFor(options.photoId, options.round, grid));
  const id = `rewards-jigsaw-${++serial}`;

  const svg = make('svg', {
    viewBox: `${-MOUNT} ${-MOUNT} ${w + 2 * MOUNT} ${h + 2 * MOUNT}`,
    class: 'rewards-jigsaw',
    role: 'img',
    'aria-label': options.label,
    preserveAspectRatio: 'xMidYMid meet',
  });
  svg.append(make('rect', { class: 'rewards-mount', x: -MOUNT, y: -MOUNT, width: w + 2 * MOUNT, height: h + 2 * MOUNT, rx: 14 }));
  const image = () => make('image', { href: src!, x: 0, y: 0, width: w, height: h, preserveAspectRatio: 'none' });
  if (src) svg.append(image());

  const earned = make('g', { class: 'rewards-earned' });
  const covered = make('g', { class: 'rewards-covered' });
  const arriving = make('g');
  const pieces = paths.map((d, cell) => make('path', { d, 'data-cell': cell, 'vector-effect': 'non-scaling-stroke' }));
  let count = 0;

  const uncover = (cell: number) => {
    const piece = pieces[cell]!;
    piece.setAttribute('class', src ? 'rewards-piece is-earned' : 'rewards-piece is-earned is-blank');
    earned.append(piece);
  };
  for (const [cell, piece] of pieces.entries()) {
    piece.setAttribute('class', 'rewards-piece is-covered');
    covered.append(pieces[cell]!);
  }
  const showUpTo = (wanted: number) => {
    arriving.replaceChildren();
    while (count < Math.min(wanted, order.length)) uncover(order[count++]!);
    svg.setAttribute('data-count', String(count));
  };
  svg.append(earned, covered, arriving);
  showUpTo(options.count);

  return {
    element: svg,
    showUpTo,
    get count() {
      return count;
    },
    add(animate) {
      if (count >= order.length) return;
      const cell = order[count++]!;
      svg.setAttribute('data-count', String(count));
      if (!animate) return uncover(cell);
      const clip = make('clipPath', { id: `${id}-${cell}` });
      clip.append(make('path', { d: paths[cell]! }));
      const falling = make('g', { class: 'rewards-falling' });
      if (src) {
        const part = image();
        part.setAttribute('clip-path', `url(#${id}-${cell})`);
        falling.append(clip, part);
      }
      falling.append(make('path', { d: paths[cell]!, class: src ? 'rewards-piece is-earned' : 'rewards-piece is-earned is-blank', 'vector-effect': 'non-scaling-stroke' }));
      arriving.append(falling);
      // Grown about its own middle, a little above its place.
      const x = ((cell % grid.cols) + 0.5) * (w / grid.cols);
      const y = (Math.floor(cell / grid.cols) + 0.5) * (h / grid.rows);
      const at = (lift: number, scale: number) => `translate(${x}px, ${y - lift}px) scale(${scale}) translate(${-x}px, ${-y}px)`;
      const movement = falling.animate(
        [
          { transform: at(36, 1.14), opacity: 0 },
          { opacity: 1, offset: 0.45 },
          { transform: at(0, 1), opacity: 1 },
        ],
        { duration: 650, easing: 'cubic-bezier(0.25, 0.8, 0.3, 1)' },
      );
      const land = () => {
        if (!falling.isConnected) return;
        falling.remove();
        uncover(cell);
      };
      movement.finished.then(land, land);
    },
  };
}
