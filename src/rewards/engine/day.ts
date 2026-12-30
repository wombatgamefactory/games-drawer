// Calendar days, worked out by arithmetic from a time and an offset so that nothing here reads a clock.
// A day starts at 04:00 local time. Keys are "2026-12-30".

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const two = (n: number): string => String(n).padStart(2, '0');

/** The local calendar date of (time minus 4 hours). */
export function dayKey(at: number, utcOffsetMinutes: number): string {
  return keyOfDayNumber(Math.floor((at + utcOffsetMinutes * 60_000 - 4 * HOUR) / DAY));
}

/** Days since 01/01/1970 to a date key. */
function keyOfDayNumber(days: number): string {
  const z = days + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const day = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const month = mp < 10 ? mp + 3 : mp - 9;
  const year = yoe + era * 400 + (month <= 2 ? 1 : 0);
  return `${year}-${two(month)}-${two(day)}`;
}

export function dayNumber(key: string): number {
  const [y = 0, month = 1, day = 1] = key.split('-').map(Number);
  const year = month <= 2 ? y - 1 : y;
  const era = Math.floor(year / 400);
  const yoe = year - era * 400;
  const doy = Math.floor((153 * (month > 2 ? month - 3 : month + 9) + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

/** "30/12/2026" */
export function dateText(key: string): string {
  const [year, month, day] = key.split('-');
  return `${day}/${month}/${year}`;
}
