// Types for the tests.
export class PackError extends Error {}

export type Prepared =
  | { ok: true; jpeg: Uint8Array; width: number; height: number; words?: string[] }
  | { ok: false; reason: 'heic' | 'type' | 'damaged' };

export type Prepare = (files: string[], log: (line: string) => void) => Promise<Prepared[]>;

export interface PackResult {
  changed: boolean;
  added: string[];
  updated: string[];
  removed: string[];
  restored: string[];
  skipped: { name: string; reason: string }[];
  warnings: string[];
  preview: string | null;
  codeFile: string | null;
  total?: number;
  rekeyed?: boolean;
}

export function makePack(options: {
  input: string;
  out: string;
  repo: string;
  remove?: boolean;
  newCode?: boolean;
  prepare?: Prepare;
  log?: (line: string) => void;
}): Promise<PackResult>;

export const prepareWithPython: Prepare;
export function assertCleanJpeg(bytes: Uint8Array): void;
export function isInside(child: string, parent: string): boolean;
export function parseSubject(text: string): { x: number; y: number; w: number; h: number } | null;
export function rawKey(code: string, salt: string, iterations: number): Promise<Buffer>;
export function emptyIndexText(): string;
