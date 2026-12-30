// The count, as a card player would call it aloud.
import type { PegScore, ShowItem } from './score';

const NUMBERS = ['nought', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const teens = ['thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const tens = ['twenty', 'thirty'];

export function numberWord(n: number): string {
  if (n < 13) return NUMBERS[n]!;
  if (n < 20) return teens[n - 13]!;
  const rest = n % 10;
  return `${tens[Math.floor(n / 10) - 2]!}${rest ? `-${NUMBERS[rest]!}` : ''}`;
}

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

function name(item: ShowItem): string {
  if (item.kind === 'pair') return item.cards.length === 2 ? 'a pair' : item.cards.length === 3 ? 'three of a kind' : 'four of a kind';
  if (item.kind === 'run') return `a run of ${numberWord(item.points)}`;
  if (item.kind === 'flush') return `a flush of ${numberWord(item.points)}`;
  return 'one for his nob';
}

/**
 * One line per item, each carrying the running total: "Fifteen two", "Fifteen four", "and a pair
 * makes six".
 */
export function calls(items: readonly ShowItem[]): string[] {
  let total = 0;
  return items.map((item, i) => {
    total += item.points;
    if (item.kind === 'fifteen') return `Fifteen ${numberWord(total)}`;
    if (i === 0) {
      return item.kind === 'nobs' ? 'One for his nob' : `${capital(name(item))} for ${numberWord(total)}`;
    }
    return `${capital(name(item))} makes ${numberWord(total)}`;
  });
}

const PEG_WORDS: Record<string, string> = {
  'fifteen 2': 'Fifteen for two',
  '31 for 2': 'Thirty-one for two',
  pair: 'A pair for two',
  'pair royal': 'Three of a kind for six',
  'double pair royal': 'Four of a kind for twelve',
  go: 'One for the go',
  'last card': 'One for last card',
  'his heels': 'Two for his heels',
};

/** "A run of three", "Fifteen for two". */
export function pegCall(score: PegScore): string {
  return PEG_WORDS[score.what] ?? `A run of ${numberWord(score.points)}`;
}
