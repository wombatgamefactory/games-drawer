// History: what has been played, the bests, and keeping a copy of it all. The figures are worked out in
// stats.ts, the backup file is described and checked in backup.ts.
import './history.css';
import type { CreateHistory } from '../contracts/services';
import { RESTORED_KEY } from './backup';
import { mountBackup } from './backup-panel';
import { allResults, mountHistoryScreen, mountSummary } from './screen';
import { endLines } from './stats';

export const createHistory: CreateHistory = (app) => ({
  async start() {
    const { storage } = app.platform;
    if ((await storage.get('history', RESTORED_KEY)) !== true) return;
    await storage.delete('history', RESTORED_KEY);
    app.ui.toast('Your copy has been brought back.', { tone: 'good' });
  },
  mountScreen: (element) => mountHistoryScreen(app, element),
  mountGameSummary: (element, gameId, settingKey) => mountSummary(app, element, gameId, settingKey),
  async gameEndLines(result) {
    const manifest = app.games.find((game) => game.id === result.gameId);
    if (!manifest) return [];
    const earlier = (await allResults(app)).filter((r) => r.id !== result.id && r.gameId === result.gameId && r.settingKey === result.settingKey);
    return endLines(manifest, result, earlier);
  },
  mountSettings: (element) => mountBackup(app, element),
});
