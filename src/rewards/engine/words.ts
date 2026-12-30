// Every word the rewards show, as the reward design writes them (RW29 to RW32).
import { dateText } from './day';
import type { Award, LineId } from './state';
import { AMOUNTS, FULL_GAMES_A_DAY, NEW_GAME_BONUS, PIECES } from './values';
import type { RewardGame } from './values';

export const pieces = (n: number): string => `${n} ${n === 1 ? 'piece' : 'pieces'}`;

export const WORDS = {
  cardTitle: 'Your picture',
  albumButton: 'My album',
  howButton: 'How pieces work',
  welcomeBack: 'Lovely to see you. Your picture is just as you left it.',
  nothingToday: 'Finish a game today for 6 extra pieces.',
  somethingToday: 'Lovely playing. Come back whenever you like.',
  plentyToday: 'You’ve had a good long go today. Games now bring a few pieces each.',
  newToYou: `New to you: ${NEW_GAME_BONUS} more`,
  replayed: 'You’ve had the pieces for this deal already. Enjoy playing it again.',
  complete: 'Your picture is complete. It’s in your album.',
  seeAlbum: 'See my album',
  carryOn: 'Carry on',
  waiting: 'A new picture is waiting.',
  albumTitle: 'My album',
  noneFinished: 'Your finished pictures will live here.',
  repeat: 'You’ve uncovered every picture. Here is an old favourite to enjoy again.',
  newPictures: 'There are new pictures to uncover.',
  // Not in the design: for a picture that cannot be loaded.
  unavailable: 'This picture is still on its way.',
  /** A family photo on a device that hasn't had the code, as after bringing back a copy on a new iPad. */
  needsCode: 'This is a family photo. Type your family code in Settings to see it.',
} as const;

/** RW32, with Video Poker named where it differs. */
export const HOW_PIECES_WORK: readonly string[] = [
  'Finishing a game uncovers pieces of your picture. Longer games give more, and winning adds a little extra.',
  'Your first game each day brings 6 extra pieces. Trying each game for the first time brings 4, playing two different games in a day brings 2, and beating your best brings 3 (not in Video Poker).',
  'After four games in a day, each game still adds 1 to 3 pieces.',
  'If you stop a solitaire, Sudoku or Video Poker early, you get 1 piece for every two and a half minutes you played. A new game of Cribbage, Euchre, Yacht or Four Rows left unfinished brings none.',
  'Your pieces are yours to keep. Play whenever you like.',
];

export const countText = (count: number): string => `${count} of ${PIECES} pieces`;
export const stillToFinish = (count: number): string => `Still to finish: ${countText(count)}`;
export const finishedOn = (date: string): string => `Finished ${dateText(date)}`;
export const overflowText = (n: number): string => (n === 1 ? '1 piece has made a start on your next picture.' : `${n} pieces have made a start on your next picture.`);
export const totalText = (n: number): string => `${n} new ${n === 1 ? 'piece' : 'pieces'}`;

const LINE_NAMES: Record<LineId, string> = {
  finish: 'Finishing the game',
  time: 'Time spent playing',
  win: 'Winning',
  first: 'First game today',
  new: 'New to you',
  variety: 'A change of game',
  best: 'Your best yet',
};

export const awardLines = (award: Award): { label: string; amount: string; text: string }[] =>
  award.lines.map(({ id, n }) => ({ label: LINE_NAMES[id], amount: `+${n}`, text: `${LINE_NAMES[id]}: +${n}` }));

export function statusLine(countedToday: number, away: boolean): string {
  if (away) return WORDS.welcomeBack;
  if (countedToday === 0) return WORDS.nothingToday;
  return countedToday < FULL_GAMES_A_DAY ? WORDS.somethingToday : WORDS.plentyToday;
}

export function tileLines(game: RewardGame, countedToday: number, seen: boolean): string[] {
  const { finish, win, later } = AMOUNTS[game];
  // Short, so that it takes one line on a tile.
  const first = countedToday < FULL_GAMES_A_DAY ? `${pieces(finish)}, ${finish + win} for a win` : pieces(later);
  return seen ? [first] : [first, WORDS.newToYou];
}
