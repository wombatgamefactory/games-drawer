// Every amount in the reward design, in one place (rules RW3 to RW12). Nothing here is ever random.

export type RewardGame = 'klondike' | 'spider' | 'freecell' | 'pyramid' | 'cribbage' | 'euchre' | 'sudoku' | 'videopoker' | 'yacht' | 'fourrows';

/**
 * RW5 and RW7: finishing and winning, for games 1 to 4 of a day and from the fifth on. `best: false` leaves
 * a game out of RW11, where its best depends on luck and stakes that must never change the pieces.
 */
export const AMOUNTS: Record<RewardGame, { finish: number; win: number; later: number; best?: boolean }> = {
  pyramid: { finish: 2, win: 1, later: 1 },
  klondike: { finish: 3, win: 1, later: 2 },
  freecell: { finish: 4, win: 1, later: 2 },
  sudoku: { finish: 4, win: 1, later: 2 },
  spider: { finish: 5, win: 2, later: 3 },
  cribbage: { finish: 5, win: 2, later: 3 },
  euchre: { finish: 5, win: 2, later: 3 },
  videopoker: { finish: 2, win: 1, later: 1, best: false },
  yacht: { finish: 4, win: 1, later: 2 },
  fourrows: { finish: 4, win: 1, later: 2 },
};

/** RW5: this many games a day earn the full amounts. */
export const FULL_GAMES_A_DAY = 4;
/** RW4: a game ended early earns one piece for each of these. */
export const SECONDS_PER_PIECE = 150;
/** RW3: a dead end sooner than this earns nothing. */
export const MIN_DEAD_END_MOVES = 5;
export const FIRST_GAME_BONUS = 6; // RW8
export const NEW_GAME_BONUS = 4; // RW9
export const VARIETY_BONUS = 2; // RW10
export const BEST_BONUS = 3; // RW11
/** RW11: no "best yet" before this many wins of the game at that setting. */
export const WINS_BEFORE_BEST = 4;
export const WELCOME_BONUS = 4; // RW12
export const PAID_DEALS_KEPT = 5000; // RW13
export const PIECES = 24; // RW15
/** RW25 */
export const AWAY_DAYS = 14;
