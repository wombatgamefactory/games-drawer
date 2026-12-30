import type { GameContext, GameModule } from '../../contracts/game';
import { defineSolitaire } from '../../solitaire/define-solitaire';
import { scoreOf, spiderEngine } from './engine/spider';
import type { SpiderState } from './engine/spider';
import { spiderLayout } from './layout';
import { manifest } from './manifest';
import { celebrateSuit, clearedText, tableWords } from './view';
import './spider.css';

function build(context: GameContext<SpiderState>): GameModule<SpiderState> {
  return defineSolitaire<SpiderState>({
    // The counts on the table, and the moment in which a completed suit is seen whole.
    ...tableWords(),
    manifest,
    engine: spiderEngine,
    layout: spiderLayout,
    dealFrom: 'st1',
    status: (state) => `Score ${scoreOf(state)}`,
    result: (state, moves) => ({
      measures: { score: scoreOf(state) },
      highlights: { suitsCleared: state.done.length },
      summary: [`${moves.length} ${moves.length === 1 ? 'move' : 'moves'}`, `Score ${scoreOf(state)}`],
    }),
    afterMove: (stage, before, after) => {
      if (after.done.length <= before.done.length) return;
      celebrateSuit(stage, `f${after.done.length}`, context.platform.reducedMotion());
      context.ui.toast(clearedText(after.done[after.done.length - 1]![0]!, after.done.length), { tone: 'good' });
    },
  });
}

export const game: GameModule<SpiderState> = {
  manifest,
  engine: spiderEngine,
  mount: (context) => build(context).mount(context),
};
