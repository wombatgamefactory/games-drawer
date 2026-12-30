// Everything the device provides. The web version is in src/platform/web; an iOS app would supply
// another implementation of this one interface and change nothing else.
import type { AppStorage } from './storage';
import type { Disposer } from './game';

export interface Platform {
  readonly kind: 'web' | 'ios';
  readonly storage: AppStorage;
  /** "0.1.0" */
  readonly appVersion: string;
  /** When this build was made, "20261230-1130". */
  readonly appBuild: string;

  /** Milliseconds since 1970. The only clock the app reads. */
  now(): number;
  /** Minutes to add to UTC for local time at `at` (60 in British Summer Time). */
  utcOffsetMinutes(at: number): number;
  /** A fresh whole number from 0 to 4294967295. */
  randomSeed(): number;
  /** A new unique id. */
  newId(): string;

  isOnline(): boolean;
  onOnlineChange(listener: (online: boolean) => void): Disposer;
  /** False when another app or tab is in front. */
  isVisible(): boolean;
  onVisibilityChange(listener: (visible: boolean) => void): Disposer;
  reducedMotion(): boolean;

  /** Opens the share sheet. Must be called directly from a tap. */
  share(content: { title?: string; text?: string; files?: File[] }): Promise<'shared' | 'cancelled' | 'unavailable'>;
  /** Hands the player a file: the share sheet where possible, otherwise a download. */
  saveFile(file: File): Promise<'saved' | 'cancelled' | 'failed'>;
  /** Lets the player choose a file. Null if they change their mind. */
  pickFile(accept: string): Promise<File | null>;
  /** Opens a ready-written email. */
  openEmail(message: { to: string; subject: string; body: string }): void;
  copyText(text: string): Promise<boolean>;
  /** Starts the app again from its home screen, for instance after restoring a backup. */
  restart(): void;
  /** A small tap, where the device has one. Does nothing on an iPad. */
  haptic(kind: 'light' | 'success'): void;

  install: InstallInfo;
  updates: UpdateControl;
  /** Plain facts for a bug report. No names or identifiers. */
  describeDevice(): Record<string, string | number | boolean>;
}

export interface InstallInfo {
  /**
   * `installed`: running from the Home Screen (or as an app).
   * `ios-safari`: in a Safari tab on an iPad or iPhone, where adding to the Home Screen is worthwhile.
   * `other`: any other browser.
   */
  readonly state: 'installed' | 'ios-safari' | 'other';
  readonly device: 'ipad' | 'iphone' | 'other';
  /** Asks the browser not to clear our storage. */
  requestPersistence(): Promise<boolean>;
}

export interface UpdateControl {
  /** Starts watching for a new version. */
  start(): void;
  /** True once a new version is downloaded and waiting. */
  readonly ready: boolean;
  onReady(listener: () => void): Disposer;
  /** Switches to the new version by reloading. Only call at a safe moment. */
  apply(): void;
  /** Resolves true once everything needed offline is stored. */
  offlineReady(): Promise<boolean>;
}
