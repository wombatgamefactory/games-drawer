// Error messages are the one part of a report whose words we don't choose, so they are scrubbed of
// anything that could be a family code, a key or a web address's private parts before they are kept.
import { checkCode } from '../photos/code';

const HIDDEN = '[hidden]';
export const MESSAGE_LENGTH = 240;

export function scrub(text: string): string {
  return (
    text
      .replace(/\b(data|blob):[^\s'")]+/gi, '$1:[link]')
      // What follows "#" or "?" in an address may be a family code.
      .replace(/([a-z][a-z0-9+.-]*:\/\/[^\s?#'")]*)[?#][^\s'")]*/gi, '$1')
      .replace(/#[^\s'")]{12,}/g, `#${HIDDEN}`)
      .replace(/\b(code|family|key|secret|password|passphrase)(\s*[=:]\s*)(['"]?)[^\s'",;]+/gi, `$1$2$3${HIDDEN}`)
      // A code in its groups: with hyphens, or spaced out and adding up.
      .replace(/\b[a-z0-9]{4}(?:-[a-z0-9]{4}){2,}(?:-[a-z0-9]{1,4})?\b/gi, HIDDEN)
      .replace(/(?<![a-z0-9])(?:[a-z0-9]{4}[\s._|]+){4}[a-z0-9]{4}(?![a-z0-9])/gi, (found) => (checkCode(found).ok || found === found.toUpperCase() ? HIDDEN : found))
      // Long unbroken runs: keys, hashes, a code typed without gaps.
      .replace(/[a-z0-9+=_-]{16,}/gi, (found) => {
        const mixed = /\d/.test(found) && /[a-z]/i.test(found);
        const capitals = found === found.toUpperCase() && /[A-Z]/.test(found);
        return mixed || capitals || checkCode(found).ok ? HIDDEN : found;
      })
  );
}

/** An error in a line: its name and message, and where in our own files it came from. */
export function describeError(error: unknown): string {
  if (typeof error === 'string') return scrub(error).slice(0, MESSAGE_LENGTH);
  const e = error as { name?: unknown; message?: unknown; stack?: unknown; cause?: { name?: unknown; message?: unknown } } | null;
  // Anything else is not written out: we don't know what it holds.
  if (!e || typeof e.message !== 'string') return `something thrown that was not an error (${typeof error})`;
  let text = `${typeof e.name === 'string' ? e.name : 'Error'}: ${e.message}`;
  if (e.cause && typeof e.cause.message === 'string') text += ` (because ${String(e.cause.name ?? 'Error')}: ${e.cause.message})`;
  const where = typeof e.stack === 'string' ? /([\w.-]+\.(?:js|ts))(?:\?[^:\s]*)?:(\d+):(\d+)/.exec(e.stack) : null;
  text = scrub(text).slice(0, MESSAGE_LENGTH);
  return where ? `${text} at ${scrub(where[1]!)}:${where[2]}:${where[3]}` : text;
}
