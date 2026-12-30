// Used by the placeholder folders until each game is built.
import type { GameId, GameManifest, GameModule } from '../contracts/game';

export function comingSoon(id: GameId, name: string, tagline: string, tileArt: string): GameManifest {
  return {
    id,
    name,
    tagline,
    status: 'coming-soon',
    kind: 'solitaire',
    tileArt,
    options: [],
    settingKey: () => 'standard',
    settingLabel: () => 'Standard',
    measures: [],
    winnableDeals: false,
    howToPlay: { sections: [] },
  };
}

export function notBuilt(manifest: GameManifest): GameModule {
  const refuse = (): never => {
    throw new Error(`${manifest.name} is not ready yet.`);
  };
  return {
    manifest,
    engine: { id: manifest.id, version: 0, create: refuse, apply: refuse, legalMoves: refuse, outcome: refuse },
    mount: refuse,
  };
}
