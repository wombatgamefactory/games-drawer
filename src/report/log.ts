// The last few errors and events, kept on the device so that they survive closing and opening the app.
import type { Platform } from '../contracts/platform';
import { describeError, scrub } from './privacy';

export const ERRORS_KEPT = 12;
export const EVENTS_KEPT = 30;
/** How long to wait before believing that a failed module load was not caused by leaving the page. */
export const LEAVING_PATIENCE_MS = 1000;

/** A module still loading when the page is left fails with one of these. */
const INTERRUPTED = /Importing a module script failed|dynamically imported module|Load failed|Failed to fetch/i;

export interface LoggedError {
  at: number;
  where: string;
  message: string;
  /** How many times in a row. */
  times: number;
}
export interface LoggedEvent {
  at: number;
  what: string;
}
interface Stored {
  version: 1;
  errors: LoggedError[];
  events: LoggedEvent[];
}

export function createLog(platform: Platform) {
  const errors: LoggedError[] = [];
  const events: LoggedEvent[] = [];
  const pending = new Set<() => void>();
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let leaving = false;
  let loaded = false;

  const persist = () => {
    if (!loaded || leaving) return;
    const value: Stored = { version: 1, errors, events };
    void platform.storage.put('report', 'log', value).catch(() => undefined);
  };

  const add = (entry: LoggedError) => {
    const last = errors[errors.length - 1];
    if (last && last.message === entry.message && last.where === entry.where) {
      last.times++;
      last.at = entry.at;
    } else errors.push(entry);
    errors.splice(0, errors.length - ERRORS_KEPT);
    persist();
  };

  return {
    errors,
    events,
    error(error: unknown, where: string): void {
      try {
        if (leaving) return;
        const entry = { at: platform.now(), where: scrub(String(where)).slice(0, 60), message: describeError(error), times: 1 };
        if (!INTERRUPTED.test(entry.message)) return add(entry);
        const record = () => {
          pending.delete(record);
          if (!leaving) add(entry);
        };
        pending.add(record);
        const timer = setTimeout(() => {
          timers.delete(timer);
          if (pending.has(record)) record();
        }, LEAVING_PATIENCE_MS);
        timers.add(timer);
      } catch {
        // A logger never costs anything.
      }
    },
    note(what: string): void {
      try {
        if (leaving) return;
        events.push({ at: platform.now(), what: scrub(String(what)).slice(0, 100) });
        events.splice(0, events.length - EVENTS_KEPT);
        persist();
      } catch {
        // As above.
      }
    },
    /** The page is going: drop anything not yet believed. */
    leaving(): void {
      leaving = true;
      pending.clear();
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
    },
    staying(): void {
      leaving = false;
    },
    /** A report is being opened: it gets everything known. */
    flush(): void {
      for (const record of [...pending]) record();
    },
    async load(): Promise<void> {
      try {
        const stored = await platform.storage.get<Stored>('report', 'log');
        if (stored?.version === 1) {
          errors.unshift(...stored.errors);
          events.unshift(...stored.events);
          errors.splice(0, errors.length - ERRORS_KEPT);
          events.splice(0, events.length - EVENTS_KEPT);
        }
      } catch {
        // Old entries are a help, not a need.
      }
      loaded = true;
      persist();
    },
  };
}

export type Log = ReturnType<typeof createLog>;
