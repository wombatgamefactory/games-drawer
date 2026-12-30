// How a written report leaves the device. Today: an email that the player sends. Sending it
// automatically later would be another of these, given to createReportWith; nothing else would change.
import type { Platform } from '../contracts/platform';
import type { Email } from './compose';

export interface Transport {
  /** Called directly from a tap. */
  send(report: Email): void;
}

export const emailTransport = (platform: Platform): Transport => ({ send: (email) => platform.openEmail(email) });
