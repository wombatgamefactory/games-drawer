# The Games Drawer

Ten quiet games to play in the browser, made for an iPad: Klondike, Spider, FreeCell and Pyramid
solitaire, Cribbage and Euchre against computer players, Sudoku, Video Poker, and two dice games, Yacht and Four Rows. Playing uncovers a picture, a few
pieces at a time.

- Works without an internet connection after the first visit, and from the Home Screen like an app.
- Everything is kept on the device. No accounts, no adverts, no tracking, nothing loaded from other sites.
- Large, clear cards; suits that can be told apart without colour; undo and hints without penalty.

Play it at <https://www.wombatgamefactory.com/games-drawer/>. On an iPad, open that page in Safari, tap
Share, then **Add to Home Screen**, and play from there.

## Running it

You need Node 24 or later.

```
npm ci
npm run dev
```

Then open <http://localhost:4310/games-drawer/>. Set `GD_PORT` to use another port.

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run typecheck` | Type check, with the rules engines checked separately without browser types |
| `npm test` | Unit tests |
| `npm run test:browser` | Browser tests in WebKit at iPad size, both ways up |
| `npm run test:built` | Builds, then tests offline use and updates |
| `npm run build` | Production build into `dist/` |
| `npm run check` | All of the above, in order |
| `node tests/qa/sweep.mjs` | The publication check: nothing private, nothing loaded from elsewhere. Run after a build |

The browser tests need WebKit once: `npx playwright install webkit`.

`/games-drawer/dev/table.html` on the development server shows every card face and the parts used for
games against computer players. It is not part of the production build.

## How it is arranged

TypeScript, built with Vite. There are no runtime dependencies and no framework.

| Folder | What is in it |
|---|---|
| `src/engine` | Cards, seeded random numbers and the contracts for rules engines |
| `src/games/<name>` | One folder per game: `engine/` holds its rules and nothing else |
| `src/table`, `src/solitaire`, `src/cards`, `src/ui` | The card table, the shared solitaire behaviour, card art, buttons and dialogs |
| `src/dice` | The dice the two dice games share |
| `src/shell` | Home screen, game screen, settings, saving |
| `src/platform` | Everything the device provides, behind one interface |
| `src/rewards`, `src/photos`, `src/history`, `src/report` | Picture rewards, pictures, history and backup, problem reports |
| `scripts` | Makes the icons, and runs jobs |

Pushing to `main` tests, builds, checks and publishes it (`.github/workflows/deploy.yml`). A push runs a part of
the browser tests; all of them can be run by hand from the Actions tab, or here with `npm run test:browser`.

## Copyright

© 2026 Dean Morris. All rights reserved. Made by Wombat Game Factory. The source is here to be read, not
reused: see [LICENSE.md](LICENSE.md). Contact: info@wombatgamefactory.com
