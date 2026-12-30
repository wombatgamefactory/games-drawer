// Pictures for the home tiles, made from the same shapes as the cards. viewBox 0 0 160 120.
import { SUIT_PATHS } from '../cards/face';
import { rankOf, suitOf } from '../engine/cards';
import type { CardId } from '../engine/cards';

/** One small, simplified card: a big rank and a big suit. */
export function miniCard(card: CardId, x: number, y: number, turn = 0, scale = 1): string {
  const suit = suitOf(card);
  const rank = rankOf(card) === 'T' ? '10' : rankOf(card);
  return `<g transform="translate(${x} ${y}) rotate(${turn}) scale(${scale})">
    <rect x="-22" y="-31" width="44" height="62" rx="6" fill="#17382c" opacity=".16" transform="translate(1.5 2.5)"/>
    <rect x="-22" y="-31" width="44" height="62" rx="6" fill="#fffdf7" stroke="#d9ccb0" stroke-width="1"/>
    <g style="fill:var(--suit-${suit})"><text x="-17" y="-10" class="card-rank" style="font-size:20px">${rank}</text>
    <path d="${SUIT_PATHS[suit]}" transform="translate(0 11) scale(1.15)"/></g></g>`;
}

/** The back of a small card. */
export function miniBack(x: number, y: number, turn = 0, scale = 1): string {
  return `<g transform="translate(${x} ${y}) rotate(${turn}) scale(${scale})">
    <rect x="-22" y="-31" width="44" height="62" rx="6" fill="#fffdf7" stroke="#d9ccb0" stroke-width="1"/>
    <rect x="-18" y="-27" width="36" height="54" rx="4" fill="#2f6a53"/>
    <path d="M0-14 9 0 0 14-9 0z" fill="none" stroke="#a9c9b5" stroke-width="1.5"/></g>`;
}

export const tileSvg = (inside: string): string => `<svg viewBox="0 0 160 120" aria-hidden="true">${inside}</svg>`;

/** Three cards held in a hand. */
export function fanArt(cards: [CardId, CardId, CardId]): string {
  return tileSvg(miniCard(cards[0], 42, 66, -13, 1.3) + miniCard(cards[1], 80, 56, 0, 1.3) + miniCard(cards[2], 118, 66, 13, 1.3));
}
