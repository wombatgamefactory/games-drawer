// Two ways of timing a game. No timers and no real clock in here: the caller says what time it is.

/** Longer gaps between touches than this count as this (the player went to make tea). */
export const LONGEST_GAP_MS = 60_000;

export class GameClock {
  /** Gaps between touches, each capped, while on screen. For rewards. */
  activeMs: number;
  /** From the first move, uncapped, while on screen. For fastest wins (rule G6). */
  playMs: number;
  private visible = true;
  private playing: boolean;
  /** Screen time since the last touch. */
  private gapMs = 0;
  private last: number;

  /** Opening the game counts as a touch. */
  constructor(now: number, saved: { activeMs: number; playMs: number; playing: boolean } = { activeMs: 0, playMs: 0, playing: false }) {
    this.last = now;
    this.activeMs = saved.activeMs;
    this.playMs = saved.playMs;
    this.playing = saved.playing;
  }

  private advance(now: number): void {
    // A clock put back never takes time away.
    const passed = Math.max(0, now - this.last);
    this.last = now;
    if (!this.visible) return;
    this.gapMs += passed;
    if (this.playing) this.playMs += passed;
  }

  touch(now: number): void {
    this.advance(now);
    this.activeMs += Math.min(this.gapMs, LONGEST_GAP_MS);
    this.gapMs = 0;
  }

  /** The first move has been made. */
  startPlaying(now: number): void {
    if (this.playing) return;
    this.advance(now);
    this.playing = true;
  }

  /** The deal was started again: records are timed from its next first move. */
  restart(now: number): void {
    this.advance(now);
    this.playing = false;
    this.playMs = 0;
  }

  setVisible(visible: boolean, now: number): void {
    this.advance(now);
    this.visible = visible;
  }

  /** Bring the figures up to date without counting a touch. */
  read(now: number): { activeMs: number; playMs: number } {
    this.advance(now);
    return { activeMs: Math.round(this.activeMs), playMs: Math.round(this.playMs) };
  }
}
