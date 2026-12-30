// Line icons, 24 x 24, drawn for this app. They always sit beside a word, never alone.
const PATHS = {
  home: 'M4 11.2 12 4.5l8 6.7M6 9.8V19a1 1 0 0 0 1 1h3.5v-5.5h3V20H17a1 1 0 0 0 1-1V9.8',
  back: 'M14.5 5.5 8 12l6.5 6.5',
  menu: 'M4.5 7h15M4.5 12h15M4.5 17h15',
  undo: 'M8.5 5 4.5 9l4 4M4.5 9H14a5.2 5.2 0 0 1 0 10.4H9',
  hint: 'M9 16.2c-2-1.2-3.2-3-3.2-5.2a6.2 6.2 0 0 1 12.4 0c0 2.2-1.2 4-3.2 5.2V18H9zM9.8 20.8h4.4',
  new: 'M7.5 7.5V5a1 1 0 0 1 1-1h9.5a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-2.5M5 7.5h9.5a1 1 0 0 1 1 1V19a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1zM10.2 11v5.5M7.5 13.7H13',
  restart: 'M19 12a7 7 0 1 1-2.3-5.2M19.2 3.8v4h-4',
  finish: 'M5 13l4.5 4.5L19 7.5',
  help: 'M9.2 9.3a2.9 2.9 0 1 1 4.2 2.6c-.9.5-1.4 1.1-1.4 2.1M12 17.2v.1M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
  settings: 'M4.5 7h15M4.5 12h15M4.5 17h15M15 4.8v4.4M9 9.8v4.4M15 14.8v4.4',
  report: 'M4.5 6.5h15v11h-15zM4.8 7l7.2 6 7.2-6',
  close: 'M6.5 6.5l11 11M17.5 6.5l-11 11',
  options: 'M5 8h14M5 16h14M9 5.5v5M15 13.5v5',
  album: 'M4.5 5.5h15v13h-15zM5 15.5l4-4 3.5 3.5 2.5-2.5 4 4M15.3 9.2v.1',
  history: 'M12 7.5V12l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
  share: 'M12 14.5V4M8.5 7 12 3.7 15.5 7M8 10.5H6.5v9.5h11v-9.5H16',
  add: 'M5 5h14v14H5zM12 8.5v7M8.5 12h7',
  play: 'M8 5.5v13l10.5-6.5z',
  dealer: 'M12 4v16M4 12h16',
  save: 'M12 4v10.5M8.5 11l3.5 3.7 3.5-3.7M5 19.5h14',
} as const;

export type IconName = keyof typeof PATHS;

export function icon(name: IconName): string {
  return `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${PATHS[name]}"/></svg>`;
}
