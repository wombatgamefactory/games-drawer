import { button } from '../ui/components';
import type { Shell } from './app';

/** The quiet way to report a problem, for every screen that has no Menu or Settings section of its own. */
export function reportLink(shell: Shell): HTMLButtonElement {
  const link = button({ label: 'Something went wrong?', look: 'quiet', id: 'report', onPress: () => shell.openReport() });
  link.classList.add('report-link');
  return link;
}
