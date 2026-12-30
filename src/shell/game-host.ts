// The screen a game is played on: the bars round the table, the clock, saving, the new-game dialog,
// the menu and the end panel. The game itself is a GameModule and fills the space in the middle.
import { GAME_IDS } from '../contracts/game';
import type {
  ChromeAction, EndReport, GameContext, GameId, GameManifest, GameModule, GameProgress, MountedGame, OptionSpec,
} from '../contracts/game';
import type { GameResult, SavedGame } from '../contracts/result';
import type { GameOptions } from '../engine/engine';
import { loadGame, manifestOf } from '../games/registry';
import { button, choices, openDialog, showHowToPlay } from '../ui/components';
import { el } from '../ui/dom';
import { icon } from '../ui/icons';
import type { Screen, Shell } from './app';
import { GameClock } from './clock';
import { dealKeyOf, loadSave, previousResult, recordEnd } from './keeper';
import { reportLink } from './report-link';
import { openSettingsDialog } from './settings-screen';

/** Fills gaps with defaults and drops anything the game no longer offers. */
export function tidyOptions(specs: readonly OptionSpec[], given: GameOptions): GameOptions {
  return Object.fromEntries(
    specs.map((spec) => {
      const value = given[spec.key];
      return [spec.key, spec.choices.some((choice) => choice.value === value) ? value! : spec.default];
    }),
  );
}

interface Playing {
  save: Omit<SavedGame, 'moves' | 'state' | 'extra' | 'updatedAt' | 'activeMs' | 'playMs'>;
  clock: GameClock;
  mounted: MountedGame | null;
  latest: GameProgress | null;
  ended: boolean;
}

export async function mountGame(shell: Shell, element: HTMLElement, gameId: GameId, deepLink?: { seed: number; options: GameOptions }): Promise<Screen> {
  const manifest = manifestOf(gameId);
  if (manifest.status !== 'ready') {
    shell.go('home');
    return { dispose: () => undefined };
  }
  const host = new GameHost(shell, element, manifest);
  await host.open(deepLink);
  return host;
}

class GameHost implements Screen {
  private module: GameModule | null = null;
  private playing: Playing | null = null;
  private disposed = false;
  private lastWrite: Promise<unknown> = Promise.resolve();
  private readonly table = el('div', { class: 'table' });
  private readonly status = el('span', { class: 'game-status' });
  private readonly gameActions = el('div', { class: 'actions-game' });
  private readonly shellActions = el('div', { class: 'actions-shell' });
  private menuItems: ChromeAction[] = [];
  private readonly stops: (() => void)[] = [];

  constructor(
    private readonly shell: Shell,
    private readonly element: HTMLElement,
    private readonly manifest: GameManifest,
  ) {
    element.append(
      el(
        'header',
        { class: 'game-bar' },
        button({ label: 'Home', icon: 'home', id: 'home', onPress: () => shell.go('home') }),
        el('div', { class: 'game-title' }, el('h1', { text: manifest.name }), this.status),
      ),
      this.table,
      el('nav', { class: 'actions', 'aria-label': 'Game controls' }, this.gameActions, this.shellActions),
    );
    this.shellActions.append(
      button({ label: 'New game', icon: 'new', id: 'new-game', onPress: () => void this.askForNewGame() }),
      button({ label: 'Menu', icon: 'menu', id: 'menu', onPress: () => this.openMenu() }),
    );

    const touch = () => this.playing?.clock.touch(shell.platform.now());
    window.addEventListener('pointerdown', touch, true);
    window.addEventListener('keydown', touch, true);
    this.stops.push(
      () => window.removeEventListener('pointerdown', touch, true),
      () => window.removeEventListener('keydown', touch, true),
      shell.platform.onVisibilityChange((visible) => {
        this.playing?.clock.setVisible(visible, shell.platform.now());
        if (!visible) this.writeLatest();
      }),
    );
  }

  // ---------- opening ----------

  async open(deepLink?: { seed: number; options: GameOptions }): Promise<void> {
    const { shell, manifest } = this;
    try {
      this.module = await loadGame(manifest.id);
    } catch (error) {
      shell.report.captureError(error, `loading ${manifest.id}`);
      if (!this.disposed) this.showLoadFailure();
      return;
    }
    let save: SavedGame | null = null;
    try {
      save = await loadSave(shell.platform.storage, manifest.id);
    } catch (error) {
      shell.storageProblem(error);
    }
    if (this.disposed) return;
    if (save) this.resume(save);
    else if (deepLink) await this.start(tidyOptions(manifest.options, deepLink.options), deepLink.seed);
    else this.showStartPanel();
  }

  private showLoadFailure(): void {
    this.element.classList.add('is-idle');
    this.table.replaceChildren(
      el(
        'div',
        { class: 'start-panel' },
        el('h2', { text: 'This game didn’t open' }),
        el('p', { text: 'Go back to the home screen and try again. If you have just updated, closing the app and opening it again should help.' }),
        button({ label: 'Go home', look: 'primary', onPress: () => this.shell.go('home') }),
        reportLink(this.shell),
      ),
    );
  }

  private showStartPanel(): void {
    const { manifest, shell, element, table } = this;
    element.classList.add('is-idle');
    let options = tidyOptions(manifest.options, shell.settings.optionsFor(manifest.id));
    const summary = el('div', { class: 'start-summary' });
    let stopSummary = shell.history.mountGameSummary(summary, manifest.id, manifest.settingKey(options));
    this.stops.push(() => stopSummary());
    table.replaceChildren(
      el(
        'section',
        { class: 'start-panel' },
        el('div', { class: 'start-art', html: manifest.tileArt }),
        el('h2', { text: manifest.name }),
        el('p', { class: 'start-tagline', text: manifest.tagline }),
        this.optionPicker('new-game', options, (changed) => {
          options = changed;
          stopSummary();
          summary.replaceChildren();
          stopSummary = shell.history.mountGameSummary(summary, manifest.id, manifest.settingKey(options));
        }),
        summary,
        el(
          'div',
          { class: 'start-buttons' },
          button({ label: 'Play', icon: 'play', look: 'primary', id: 'play', onPress: () => void this.start(options) }),
          button({ label: 'How to play', icon: 'help', id: 'how-to-play', onPress: () => void showHowToPlay(manifest.name, manifest.howToPlay) }),
        ),
      ),
    );
  }

  private optionPicker(applies: OptionSpec['applies'], options: GameOptions, onChange: (options: GameOptions) => void): HTMLElement {
    let current = options;
    return el(
      'div',
      { class: 'option-list' },
      ...this.manifest.options
        .filter((spec) => spec.applies === applies)
        .map((spec) =>
          choices({
            label: spec.label,
            help: spec.help,
            value: current[spec.key]!,
            choices: spec.choices,
            onChange: (value) => {
              current = { ...current, [spec.key]: value };
              onChange(current);
            },
          }),
        ),
    );
  }

  private async start(options: GameOptions, seed?: number): Promise<void> {
    const { shell, manifest } = this;
    const { platform } = shell;
    shell.settings.setOptionsFor(manifest.id, options);
    void platform.install.requestPersistence();
    const settingKey = manifest.settingKey(options);
    const deal =
      seed === undefined
        ? await shell.deals.next(manifest.id, settingKey, manifest.winnableDeals && shell.settings.get('winnableDeals'))
        : { seed, knownWinnable: false };
    const previous = await previousResult(platform.storage, manifest.id).catch(() => null);
    if (this.disposed) return;
    const now = platform.now();
    this.mount(
      {
        save: {
          schema: 1,
          runId: platform.newId(),
          gameId: manifest.id,
          seed: deal.seed,
          options,
          settingKey,
          knownWinnable: deal.knownWinnable,
          engineVersion: this.module!.engine.version,
          startedAt: now,
        },
        clock: new GameClock(now),
        mounted: null,
        latest: null,
        ended: false,
      },
      null,
      previous,
    );
  }

  private resume(saved: SavedGame): void {
    const { moves, state, extra, activeMs, playMs, updatedAt: _updatedAt, ...save } = saved;
    this.mount(
      {
        // New any-time options may have been added since the game was saved.
        save: { ...save, options: { ...tidyOptions(this.manifest.options, save.options), ...save.options } },
        clock: new GameClock(this.shell.platform.now(), { activeMs, playMs, playing: moves.length > 0 }),
        mounted: null,
        latest: null,
        ended: false,
      },
      { moves, state, extra },
      null,
    );
  }

  private mount(playing: Playing, resume: GameProgress | null, previous: GameResult | null): void {
    const { shell, module, element, table } = this;
    this.unmountGame();
    element.classList.remove('is-idle');
    this.playing = playing;
    const root = el('div', { class: 'game-root', 'data-run': playing.save.runId, 'data-seed': playing.save.seed });
    table.replaceChildren(root);
    const { runId, seed, options, settingKey, knownWinnable } = playing.save;
    shell.report.note(`${resume ? 'resumed' : 'started'} ${this.manifest.id} ${settingKey} ${seed}`);

    const context: GameContext = {
      root,
      game: { runId, seed, options, settingKey, knownWinnable, previous, resume },
      chrome: {
        setStatus: (text) => {
          if (this.playing === playing) this.status.textContent = text;
        },
        setActions: (actions) => {
          if (this.playing === playing) this.drawActions(actions);
        },
        setMenuItems: (items) => {
          if (this.playing === playing) this.menuItems = items;
        },
      },
      ui: shell.ui,
      settings: shell.settings,
      platform: shell.platform,
      save: (progress) => {
        if (playing.ended) return;
        if (progress.moves.length > 0) playing.clock.startPlaying(shell.platform.now());
        playing.latest = progress;
        this.write(playing);
      },
      finish: (report, flourish) => void this.finish(playing, report, flourish),
      askForNewGame: () => void this.askForNewGame(),
      dealAgain: () => void this.leaveFor(options),
      restarted: () => playing.clock.restart(shell.platform.now()),
      goHome: (lost) => void this.goHome(playing, lost),
    };
    try {
      playing.mounted = module!.mount(context);
    } catch (error) {
      if (!resume) throw error;
      // A save this version can't open. The player is told, and can start another.
      shell.report.captureError(error, `resuming ${this.manifest.id}`);
      playing.ended = true;
      this.unmountGame();
      this.showStartPanel();
      shell.ui.toast('That game couldn’t be opened again. Sorry about that.');
    }
  }

  private drawActions(actions: ChromeAction[]): void {
    const focused = (document.activeElement as HTMLElement | null)?.dataset?.id;
    this.gameActions.replaceChildren(
      ...actions.map((action) =>
        button({ label: action.label, icon: action.icon, id: action.id, disabled: action.disabled, look: action.primary ? 'primary' : 'plain', onPress: action.onPress }),
      ),
    );
    if (focused) this.gameActions.querySelector<HTMLElement>(`[data-id="${focused}"]`)?.focus({ preventScroll: true });
  }

  // ---------- saving ----------

  private write(playing: Playing): void {
    const { latest } = playing;
    if (!latest || playing.ended) return;
    const { platform } = this.shell;
    const now = platform.now();
    const save: SavedGame = { ...playing.save, ...latest, updatedAt: now, ...playing.clock.read(now) };
    this.lastWrite = platform.storage.put('saves', playing.save.gameId, save).catch((error: unknown) => this.shell.storageProblem(error));
  }

  private writeLatest(): void {
    if (this.playing) this.write(this.playing);
  }

  async settle(): Promise<void> {
    this.writeLatest();
    await Promise.race([this.lastWrite, new Promise((resolve) => window.setTimeout(resolve, 1500))]);
  }

  scene() {
    const { playing } = this;
    const progress = playing?.mounted?.snapshot() ?? playing?.latest;
    if (!playing || !progress) return null;
    const { gameId, runId, engineVersion, seed, options } = playing.save;
    // A copy, so that nothing that happens next can change the report.
    return structuredClone({ gameId, runId, engineVersion, seed, options, moves: progress.moves, state: progress.state });
  }

  // ---------- ending ----------

  private result(playing: Playing, report: EndReport): Omit<GameResult, 'award'> {
    const { platform } = this.shell;
    const now = platform.now();
    const { activeMs, playMs } = playing.clock.read(now);
    const { gameId, settingKey, seed } = playing.save;
    const playSeconds = Math.round(playMs / 1000);
    return {
      schema: 1,
      id: playing.save.runId,
      gameId,
      options: playing.save.options,
      settingKey,
      seed,
      dealKey: dealKeyOf(gameId, settingKey, seed),
      knownWinnable: playing.save.knownWinnable,
      ending: report.ending,
      startedAt: playing.save.startedAt,
      endedAt: now,
      utcOffsetMinutes: platform.utcOffsetMinutes(now),
      activeSeconds: Math.floor(activeMs / 1000),
      playSeconds,
      moves: report.moves,
      measures: { moves: report.moves, seconds: playSeconds, ...report.measures },
      highlights: report.highlights ?? {},
      appVersion: platform.appVersion,
    };
  }

  /** See `GameContext.goHome`. */
  private async goHome(playing: Playing, lost?: EndReport | null): Promise<void> {
    if (this.playing !== playing || playing.ended) return;
    if (lost) return this.finish(playing, lost, undefined, undefined, true);
    if (lost === null) {
      playing.ended = true;
      await this.lastWrite;
      await this.shell.platform.storage.delete('saves', this.manifest.id).catch((error: unknown) => this.shell.storageProblem(error));
    }
    this.shell.go('home');
  }

  /**
   * Records the end, then shows the panel. `next` is what "Play again" deals. With `thenHome`, a game that
   * earned nothing goes to the home screen instead of showing a panel.
   */
  private async finish(playing: Playing, report: EndReport, flourish?: Promise<unknown>, next?: GameOptions, thenHome = false): Promise<void> {
    if (playing.ended) return;
    playing.ended = true;
    const { shell } = this;
    await this.lastWrite;
    const result = this.result(playing, report);
    const recording = recordEnd(shell.platform.storage, shell.rewards, shell.report, result);
    this.lastWrite = recording;
    const { award, saved } = await recording;
    shell.report.note(`ended ${result.gameId} ${result.ending}`);
    if (!saved) shell.ui.toast('This game couldn’t be saved, but it was well played all the same.');
    const lines = saved
      ? await shell.history.gameEndLines({ ...result, award: 'recorded' }).catch((error: unknown) => {
          shell.report.captureError(error, 'history lines');
          return [];
        })
      : [];
    await flourish;
    if (this.disposed || this.playing !== playing) return;
    if (thenHome && !award?.show) return void shell.go('home');
    // A game left early that earned nothing goes straight to the next one.
    if (next && !award?.show) {
      await this.start(next);
      return;
    }

    const heading = { won: 'You won. Well done.', natural: 'Good game.', early: 'All done.' }[result.ending];
    const facts = [...(report.summary ?? [])];
    if (this.manifest.kind !== 'opponent' && result.ending === 'won') facts.push(timeText(result.playSeconds));
    const rewardArea = el('div', { class: 'end-reward' });
    const view = award?.show ? shell.rewards.mountGameEnd(rewardArea, award) : null;
    let pressed = false;
    const leave = async (then: () => void) => {
      if (pressed) return;
      pressed = true;
      await view?.complete().catch((error: unknown) => shell.report.captureError(error, 'reward panel'));
      view?.dispose();
      dialog.close();
      then();
    };
    const dialog = openDialog({
      title: heading,
      className: 'dialog-end',
      body: el(
        'div',
        {},
        facts.length > 0 ? el('p', { class: 'end-facts', text: facts.join(' · ') }) : null,
        ...lines.map((text) => el('p', { class: 'end-line', text })),
        rewardArea,
      ),
      footer: el(
        'div',
        { class: 'end-foot' },
        el(
          'div',
          { class: 'dialog-buttons' },
          button({ label: 'Play again', look: 'primary', id: 'play-again', onPress: () => void leave(() => void this.start(next ?? playing.save.options)) }),
          button({ label: 'Choose a game', id: 'choose-game', onPress: () => void leave(() => shell.go('home')) }),
        ),
        reportLink(shell),
      ),
    });
    this.stops.push(() => view?.dispose());
  }

  private async askForNewGame(): Promise<void> {
    const { playing, manifest, shell } = this;
    if (!playing || playing.ended) return;
    const inPlay = playing.mounted?.leave() != null;
    let options = tidyOptions(manifest.options, playing.save.options);
    // Two-sided games warn first (rule RW30).
    const warns = manifest.kind === 'opponent' && inPlay;
    const answer = await shell.ui.ask({
      title: warns ? 'Start a new game?' : 'New game',
      message: warns ? 'This one won’t bring any pieces.' : undefined,
      body: this.optionPicker('new-game', options, (changed) => {
        options = changed;
      }),
      buttons: [
        { id: 'new', label: warns ? 'Start new' : manifest.kind === 'solitaire' ? 'Deal' : 'Start', primary: true },
        { id: 'keep', label: 'Keep playing' },
      ],
    });
    if (answer === 'new' && this.playing === playing && !playing.ended) await this.leaveFor(options);
  }

  /** End the present game as the game itself judges, then deal another. */
  private async leaveFor(options: GameOptions): Promise<void> {
    const { playing } = this;
    if (!playing || playing.ended) return;
    const report = playing.mounted?.leave() ?? null;
    if (report) await this.finish(playing, report, undefined, options);
    else {
      playing.ended = true;
      await this.start(options);
    }
  }

  // ---------- the menu ----------

  private openMenu(): void {
    const { manifest, shell, playing } = this;
    const live = playing !== null && !playing.ended;
    const line = (action: Pick<ChromeAction, 'id' | 'label' | 'icon' | 'onPress' | 'disabled'>): HTMLElement => {
      const item = el(
        'button',
        {
          type: 'button',
          class: 'menu-item',
          'data-id': action.id,
          on: {
            click: () => {
              dialog.close();
              action.onPress();
            },
          },
        },
        el('span', { class: 'btn-icon', html: icon(action.icon) }),
        el('span', { text: action.label }),
      );
      (item as HTMLButtonElement).disabled = action.disabled ?? false;
      return item;
    };
    const anyTime = manifest.options.some((spec) => spec.applies === 'any-time');
    const dialog = openDialog({
      title: 'Menu',
      className: 'dialog-menu',
      onDismiss: () => dialog.close(),
      body: el(
        'div',
        { class: 'menu-list' },
        ...(live ? this.menuItems.map(line) : []),
        line({ id: 'how-to-play', label: 'How to play', icon: 'help', onPress: () => void showHowToPlay(manifest.name, manifest.howToPlay) }),
        anyTime && live ? line({ id: 'game-options', label: `${manifest.name} options`, icon: 'options', onPress: () => this.openAnyTimeOptions() }) : null,
        line({ id: 'settings', label: 'Settings', icon: 'settings', onPress: () => openSettingsDialog(shell) }),
        line({ id: 'report', label: 'Something went wrong?', icon: 'report', onPress: () => shell.openReport() }),
      ),
      footer: el('div', { class: 'dialog-buttons' }, button({ label: 'Back to the game', look: 'primary', id: 'back', onPress: () => dialog.close() })),
    });
  }

  private openAnyTimeOptions(): void {
    const { playing, manifest, shell } = this;
    if (!playing) return;
    const dialog = openDialog({
      title: `${manifest.name} options`,
      onDismiss: () => dialog.close(),
      body: this.optionPicker('any-time', playing.save.options, (options) => {
        playing.save.options = options;
        shell.settings.setOptionsFor(manifest.id, options);
        playing.mounted?.optionsChanged?.(options);
        this.writeLatest();
      }),
      footer: el('div', { class: 'dialog-buttons' }, button({ label: 'Done', look: 'primary', id: 'done', onPress: () => dialog.close() })),
    });
  }

  private unmountGame(): void {
    try {
      this.playing?.mounted?.unmount();
    } catch (error) {
      this.shell.report.captureError(error, `closing ${this.manifest.id}`);
    }
    this.playing = null;
    this.menuItems = [];
    this.gameActions.replaceChildren();
    this.status.textContent = '';
  }

  dispose = (): void => {
    this.disposed = true;
    for (const stop of this.stops) stop();
    this.unmountGame();
  };
}

/** "4 minutes 10 seconds" */
export function timeText(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  const part = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
  if (minutes === 0) return part(rest, 'second');
  return rest === 0 || minutes >= 10 ? part(minutes, 'minute') : `${part(minutes, 'minute')} ${part(rest, 'second')}`;
}

export const isGame = (id: string): id is GameId => (GAME_IDS as readonly string[]).includes(id);
