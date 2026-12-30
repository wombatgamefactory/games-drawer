import type { Disposer } from './game';

/** App-wide settings. Each one must do something the player can see. */
export interface AppSettings {
  /** How fast cards move and how long computer players take. */
  speed: 'relaxed' | 'normal' | 'quick';
  /** What a tap on a card does in the solitaires: play it, or pick it up and wait for a second tap. */
  tap: 'play' | 'choose';
  /** Four colours gives each suit its own. */
  suitColours: 'two' | 'four';
  /** Use the bank of winnable deals where there is one. */
  winnableDeals: boolean;
  /** G11: in the solitaires, cards that are certain never to be needed again are put away by themselves. */
  safeCards: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  speed: 'normal',
  tap: 'play',
  suitColours: 'two',
  winnableDeals: true,
  safeCards: true,
};

export interface SettingsReader {
  get<K extends keyof AppSettings>(key: K): AppSettings[K];
  onChange(listener: (key: keyof AppSettings) => void): Disposer;
}

export interface SettingsStore extends SettingsReader {
  set<K extends keyof AppSettings>(key: K, value: AppSettings[K]): void;
}
