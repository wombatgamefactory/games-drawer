// Types for the tests.
export interface Needle {
  kind: string;
  needle: string;
}

export function needlesFor(secrets: { code?: string; key?: Uint8Array; names?: string[]; captions?: string[]; words?: string[] }): Needle[];

export function scanPublished(files: { name: string; bytes: Uint8Array }[], needles: Needle[]): { file: string; kind: string }[];
