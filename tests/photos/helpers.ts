// Shared by the photo tests: throwaway folders, pictures, and running the real tool on them.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { makePack } from '../../tools/photos/pack.mjs';
import type { Prepare } from '../../tools/photos/pack.mjs';
import { deriveKey, openIndex, openPhoto, readIndex } from '../../src/photos/format';
import type { IndexFile, Pack } from '../../src/photos/format';

export const hasPillow = (): boolean => ['python', 'python3'].some((python) => spawnSync(python, ['-c', 'import PIL']).status === 0);

export function drawPictures(folder: string, ...args: string[]): void {
  const script = path.resolve('tests/photos/make-images.py');
  for (const python of ['python', 'python3']) {
    const run = spawnSync(python, [script, folder, ...args], { encoding: 'utf8' });
    if (run.status === 0) return;
    if (!run.error) throw new Error(run.stderr);
  }
}

/** A throwaway "repo" and, beside it, a photo folder. */
export function workspace() {
  const root = mkdtempSync(path.join(tmpdir(), 'gd-photos-'));
  const repo = path.join(root, 'repo');
  const input = path.join(root, 'family-photos');
  const out = path.join(repo, 'public', 'photos');
  mkdirSync(out, { recursive: true });
  mkdirSync(input);
  return { root, repo, input, out };
}
export type Workspace = ReturnType<typeof workspace>;

/**
 * Stands in for Python where the picture itself doesn't matter: a JPEG in shape only, which differs
 * whenever the original does. A file starting "bad" counts as damaged.
 */
export const shapeOnly: Prepare = async (files) =>
  files.map((file) => {
    const original = readFileSync(file);
    if (original.subarray(0, 3).toString() === 'bad') return { ok: false, reason: 'damaged' };
    const header = [0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xda, 0, 8, 1, 1, 0, 0, 63, 0];
    const body = Buffer.from(createHash('sha256').update(original).digest('hex'));
    return { ok: true, jpeg: Buffer.concat([Buffer.from(header), body, Buffer.from([0xff, 0xd9])]), width: 1200, height: 900, words: ['2019:07:04 10:11:12'] };
  });

export const addFile = (work: Workspace, name: string, content = name): void => writeFileSync(path.join(work.input, name), content);

export const run = (work: Workspace, extra: Partial<Parameters<typeof makePack>[0]> = {}) =>
  makePack({ input: work.input, out: work.out, repo: work.repo, prepare: shapeOnly, ...extra });

export function familyCode(work: Workspace, name = 'family-code.txt'): string {
  const line = readFileSync(path.join(work.input, name), 'utf8')
    .split('\n')
    .find((l) => /^[A-Z]{4}(-[A-Z]{4}){4}$/.test(l.trim()))!;
  return line.trim().replaceAll('-', '');
}

export function published(work: Workspace): IndexFile {
  const value = readIndex(readFileSync(path.join(work.out, 'index.json'), 'utf8'));
  if (value?.kind !== 'pack') throw new Error('no pack published');
  return value.index;
}

export async function opened(work: Workspace, code = familyCode(work)): Promise<{ key: CryptoKey; pack: Pack }> {
  const index = published(work);
  const key = await deriveKey(code, index.kdf.salt, index.kdf.iterations, ['decrypt']);
  return { key, pack: await openIndex(key, index) };
}

export async function picture(work: Workspace, key: CryptoKey, id: string, file: string): Promise<Buffer> {
  return Buffer.from(await openPhoto(key, readFileSync(path.join(work.out, file)), id, file));
}

/** Every file under a folder, with a fingerprint of each. */
export function fingerprint(folder: string, base = folder): Record<string, string> {
  return Object.fromEntries(
    readdirSync(folder).flatMap((name) => {
      const full = path.join(folder, name);
      return statSync(full).isDirectory()
        ? Object.entries(fingerprint(full, base))
        : [[path.relative(base, full).replaceAll('\\', '/'), createHash('sha256').update(readFileSync(full)).digest('hex')]];
    }),
  );
}
