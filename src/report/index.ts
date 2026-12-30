// Bug reports: keeps the last few errors and events, and writes an email from which the exact position
// can be rebuilt (with tools/report).
import './report.css';
import type { AppServices, CreateReport, ReportService } from '../contracts/services';
import { loadGame } from '../games/registry';
import { prepare } from './compose';
import { openReportDialog } from './dialog';
import { createLog } from './log';
import { takeSnapshot } from './snapshot';
import { emailTransport } from './transport';
import type { Transport } from './transport';

export function createReportWith(app: AppServices, transport: Transport): ReportService {
  const { platform, settings, games, ui } = app;
  const log = createLog(platform);
  let open = false;

  return {
    async start() {
      if (typeof window !== 'undefined') {
        // Errors raised while a page is being left mean nothing: a reload interrupts whatever was loading.
        window.addEventListener('pagehide', () => log.leaving());
        window.addEventListener('beforeunload', () => log.leaving());
        // A mail link can fire the events above without the page going anywhere.
        window.addEventListener('pageshow', () => log.staying());
        window.addEventListener('pointerdown', () => log.staying(), true);
      }
      await log.load();
    },
    captureError(error, where) {
      try {
        console.error(`[${where}]`, error);
      } catch {
        // Nothing to be done.
      }
      log.error(error, where);
    },
    note: (event) => log.note(event),
    async open(scene) {
      try {
        if (open && document.querySelector('.report-dialog')) return;
        open = true;
        const ready = takeSnapshot({ platform, settings, log, engineFor: async (id) => (await loadGame(id as Parameters<typeof loadGame>[0])).engine }, scene).then(prepare);
        await openReportDialog({ platform, ui, games, transport }, ready, () => (open = false));
      } catch (error) {
        open = false;
        log.error(error, 'bug report');
      }
    },
  };
}

export const createReport: CreateReport = (app) => createReportWith(app, emailTransport(app.platform));
