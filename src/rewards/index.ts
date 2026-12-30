// Picture rewards: finishing games uncovers a picture, a few jigsaw pieces at a time. The rules are in
// engine/ (pure), the stored state in service.ts and the screens in views/.
import './rewards.css';
import type { CreateRewards } from '../contracts/services';
import { createRewardsService } from './service';
import { mountAlbum } from './views/album';
import { createFinisher } from './views/finished';
import { mountGameEnd } from './views/game-end';
import { mountHomeCard } from './views/home-card';
import { mountHowPiecesWork } from './views/how';
import { probe } from './views/photo';

export const createRewards: CreateRewards = (app) => {
  const core = createRewardsService(app, { probe });
  const finisher = createFinisher(app, core);
  return {
    start: core.start,
    today: core.today,
    mountHomeCard: (element) => mountHomeCard(app, core, element),
    statusLine: core.statusLine,
    tileLines: core.tileLines,
    showWaiting: async () => {
      await finisher.run();
    },
    prepareGameEnd: core.prepareGameEnd,
    recordGameEnd: core.recordGameEnd,
    mountGameEnd: (element, award) => mountGameEnd(app, core, finisher, element, award),
    mountAlbum: (element) => mountAlbum(app, core, element),
    mountHowPiecesWork,
  };
};
