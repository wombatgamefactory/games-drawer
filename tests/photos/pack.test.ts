// The tool: identity and order, running twice, taking down, new codes, refusals, tampering and the scan.
import { mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { deriveKey, nonceOf, openIndex, openPhoto, readIndex } from '../../src/photos/format';
import { BACKUP_STORES } from '../../src/contracts/storage';
import { PackError, rawKey } from '../../tools/photos/pack.mjs';
import { needlesFor, scanPublished } from '../../tools/photos/scan.mjs';
import { addFile, familyCode, fingerprint, opened, picture, published, run, workspace } from './helpers';
import type { Workspace } from './helpers';

const made: Workspace[] = [];
const fresh = (): Workspace => {
  const work = workspace();
  made.push(work);
  return work;
};
afterEach(() => {
  for (const work of made.splice(0)) rmSync(work.root, { recursive: true, force: true });
});

/** Three photos with captions, published once. */
async function three(): Promise<Workspace> {
  const work = fresh();
  for (const name of ['beach holiday.jpg', 'Sea and Sand.jpg', 'the garden shed.png']) addFile(work, name);
  writeFileSync(path.join(work.input, 'captions.txt'), 'beach holiday.jpg | Sandcastles at Brighton | centre\nSea and Sand.jpg | Très chaud à l’été\n');
  await run(work);
  return work;
}

const ids = async (work: Workspace) => (await opened(work)).pack.photos.map((p) => p.id);
const published_files = (work: Workspace) => readdirSync(work.out).sort();

/** Every nonce now published, each with the content it was used on. */
function nonces(work: Workspace): [string, string][] {
  const files = fingerprint(work.out);
  return Object.keys(files).map((name) => {
    const full = path.join(work.out, name);
    return [name === 'index.json' ? Buffer.from(published(work).nonce, 'base64').toString('hex') : Buffer.from(nonceOf(readFileSync(full))).toString('hex'), files[name]!];
  });
}

describe('publishing', () => {
  test('an empty folder publishes nothing and makes no code', async () => {
    const work = fresh();
    const result = await run(work);
    expect(result).toMatchObject({ changed: false, codeFile: null });
    expect(readdirSync(work.out)).toEqual([]);
    expect(readdirSync(work.input)).toEqual([]);
  });

  test('only encrypted files with random names; code, state and preview stay with the originals', async () => {
    const work = await three();
    const names = published_files(work);
    expect(names).toHaveLength(4);
    for (const name of names) expect(name).toMatch(/^([0-9a-f]{32}\.bin|index\.json)$/);
    expect(readdirSync(work.input)).toEqual(expect.arrayContaining(['family-code.txt', 'photo-pack.json', 'preview-v1.html', 'preview-images']));
    const { pack, key } = await opened(work);
    expect(pack.photos.map((p) => p.caption)).toEqual(['Sandcastles at Brighton', 'Très chaud à l’été', undefined]);
    expect(pack.photos[0]!.subject).toEqual({ x: 0.3, y: 0.2, w: 0.4, h: 0.5 });
    for (const photo of pack.photos) expect((await picture(work, key, photo.id, photo.file)).subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
    expect(published(work).kdf).toMatchObject({ name: 'PBKDF2-SHA-256', iterations: 1_000_000 });
    // Padded, so that sizes say little.
    for (const name of names.filter((n) => n.endsWith('.bin'))) expect((readFileSync(path.join(work.out, name)).length - 32) % (32 * 1024)).toBe(0);
  });

  test('running twice changes nothing at all', async () => {
    const work = await three();
    const before = fingerprint(work.root);
    const result = await run(work);
    expect(result).toMatchObject({ changed: false, preview: null, added: [], updated: [] });
    expect(fingerprint(work.root)).toEqual(before);
  });

  test('adding keeps the identity, order and files of the old ones, and no nonce is used twice', async () => {
    const work = await three();
    const before = (await opened(work)).pack.photos;
    const code = familyCode(work);
    const used = new Map(nonces(work));
    const note = () => {
      for (const [nonce, content] of nonces(work)) {
        expect(used.get(nonce) ?? content, 'a nonce on two different files').toBe(content);
        used.set(nonce, content);
      }
    };
    addFile(work, 'aaa first by name.jpg');
    expect((await run(work)).added).toEqual(['aaa first by name.jpg']);
    note();
    const after = (await opened(work)).pack.photos;
    expect(after.slice(0, 3)).toEqual(before);
    expect(after).toHaveLength(4);
    expect(familyCode(work)).toBe(code);
    // A caption change rewrites only the list, under a new nonce.
    const files = published_files(work);
    writeFileSync(path.join(work.input, 'captions.txt'), 'beach holiday.jpg | A different caption\n');
    await run(work);
    note();
    expect(published_files(work)).toEqual(files);
    // Every photo encrypted again under a new code.
    await run(work, { newCode: true });
    const count = used.size;
    for (const [nonce] of nonces(work)) expect(nonce).toHaveLength(24);
    note();
    expect(used.size).toBeGreaterThanOrEqual(count + 5);
  });

  test('a renamed photo keeps its place and file; an edited one keeps its place with a new file', async () => {
    const work = await three();
    const before = (await opened(work)).pack.photos;
    addFile(work, 'renamed.jpg', 'beach holiday.jpg');
    rmSync(path.join(work.input, 'beach holiday.jpg'));
    rmSync(path.join(work.input, 'captions.txt'));
    addFile(work, 'the garden shed.png', 'recropped');
    const result = await run(work);
    expect(result.updated).toEqual(['the garden shed.png']);
    const after = (await opened(work)).pack.photos;
    expect(after.map((p) => p.id)).toEqual(before.map((p) => p.id));
    expect(after[0]!.file).toBe(before[0]!.file);
    expect(after[2]!.file).not.toBe(before[2]!.file);
    expect(published_files(work)).not.toContain(before[2]!.file);
  });

  test('a missing photo stops the run; --remove takes it down and putting it back restores it', async () => {
    const work = await three();
    const before = (await opened(work)).pack.photos;
    rmSync(path.join(work.input, 'Sea and Sand.jpg'));
    const untouched = fingerprint(work.root);
    await expect(run(work)).rejects.toThrow(/Sea and Sand\.jpg[\s\S]*--remove/);
    expect(fingerprint(work.root)).toEqual(untouched);

    expect((await run(work, { remove: true })).removed).toEqual(['Sea and Sand.jpg']);
    const down = (await opened(work)).pack;
    expect(down.photos.map((p) => p.id)).toEqual([before[0]!.id, before[2]!.id]);
    expect(down.retired).toMatchObject([{ id: before[1]!.id, width: 1200, height: 900 }]);
    expect(published_files(work)).not.toContain(before[1]!.file);
    expect((await run(work)).changed).toBe(false);

    addFile(work, 'Sea and Sand.jpg');
    expect((await run(work)).restored).toEqual(['Sea and Sand.jpg']);
    expect(await ids(work)).toEqual(before.map((p) => p.id));
  });

  test('a copy of the same picture and an unreadable one are left out and named', async () => {
    const work = await three();
    addFile(work, 'copy of beach.jpg', 'beach holiday.jpg');
    addFile(work, 'ruined.jpg', 'bad');
    addFile(work, 'holiday.mov', 'x');
    const result = await run(work);
    expect(result.skipped.map((s) => s.name).sort()).toEqual(['copy of beach.jpg', 'holiday.mov', 'ruined.jpg']);
    expect(result.changed).toBe(false);
  });

  test('a lost state file is rebuilt from what is published, keeping ids and order', async () => {
    const work = await three();
    const before = await ids(work);
    const files = published_files(work);
    rmSync(path.join(work.input, 'photo-pack.json'));
    await run(work);
    expect(await ids(work)).toEqual(before);
    expect(published_files(work)).toEqual(files);
  });

  test('--new-code: a new code, the same photos in the same places, the old code opens nothing', async () => {
    const work = await three();
    const old = familyCode(work);
    const before = await ids(work);
    const oldFiles = published_files(work);
    expect((await run(work, { newCode: true })).rekeyed).toBe(true);
    const next = familyCode(work, 'family-code-v2.txt');
    expect(next).not.toBe(old);
    expect(familyCode(work)).toBe(old); // the old file is never written over
    await expect(opened(work, old)).rejects.toThrow();
    expect((await opened(work, next)).pack.photos.map((p) => p.id)).toEqual(before);
    expect(published_files(work).filter((f) => oldFiles.includes(f))).toEqual(['index.json']);
    expect((await run(work)).changed).toBe(false);
  });

  test('a change of code cut off half-way is finished by the next run', async () => {
    const work = await three();
    const index = readFileSync(path.join(work.out, 'index.json'));
    const copies = readdirSync(work.out).map((name) => [name, readFileSync(path.join(work.out, name))] as const);
    await run(work, { newCode: true });
    // As if it had stopped after writing the code: put the old published files back.
    rmSync(work.out, { recursive: true });
    mkdirSync(work.out, { recursive: true });
    for (const [name, bytes] of copies) writeFileSync(path.join(work.out, name), bytes);
    expect(readFileSync(path.join(work.out, 'index.json'))).toEqual(index);
    await run(work);
    expect((await opened(work, familyCode(work, 'family-code-v2.txt'))).pack.photos).toHaveLength(3);
  });
});

describe('refusals', () => {
  test('originals or the code inside the repo', async () => {
    const work = fresh();
    const inside = path.join(work.repo, 'photos-here');
    mkdirSync(inside);
    writeFileSync(path.join(inside, 'a picture.jpg'), 'a');
    await expect(run(work, { input: inside })).rejects.toThrow(PackError);
    await expect(run(work, { input: work.repo })).rejects.toThrow(/inside the app/);
    await expect(run(work, { input: work.root })).rejects.toThrow(/contains the app/);
    expect(readdirSync(inside)).toEqual(['a picture.jpg']);
    // A folder outside that is really a link into the repo.
    const link = path.join(work.root, 'link');
    symlinkSync(inside, link, 'junction');
    await expect(run(work, { input: link })).rejects.toThrow(/inside the app/);
  });

  test('published photos, but no code or the wrong one', async () => {
    const work = await three();
    const other = fresh();
    addFile(other, 'something else.jpg');
    await run(other);
    writeFileSync(path.join(work.input, 'family-code.txt'), readFileSync(path.join(other.input, 'family-code.txt')));
    const before = fingerprint(work.root);
    await expect(run(work)).rejects.toThrow(/does not open/);
    rmSync(path.join(work.input, 'family-code.txt'));
    await expect(run(work)).rejects.toThrow(/no family-code\.txt/);
    delete before['family-photos/family-code.txt'];
    expect(fingerprint(work.root)).toEqual(before);
  });

  test('a stray file in the published folder', async () => {
    const work = await three();
    writeFileSync(path.join(work.out, 'holiday.jpg'), 'dropped here by mistake');
    await expect(run(work)).rejects.toThrow(/would be published: holiday\.jpg/);
  });

  test('a damaged code file, and a damaged list with nothing to rebuild it from', async () => {
    const work = await three();
    writeFileSync(path.join(work.out, 'index.json'), '{"format":"games-dr');
    rmSync(path.join(work.input, 'photo-pack.json'));
    await expect(run(work)).rejects.toThrow(/damaged/);
    writeFileSync(path.join(work.input, 'family-code.txt'), 'ABCD');
    await expect(run(work)).rejects.toThrow(/no longer reads/);
  });
});

describe('tampering is refused', () => {
  test('a changed bit, swapped files, a renamed file, a cut file', async () => {
    const work = await three();
    const { key, pack } = await opened(work);
    const [a, b] = pack.photos as [(typeof pack.photos)[0], (typeof pack.photos)[0]];
    const bytes = readFileSync(path.join(work.out, a.file));
    await expect(openPhoto(key, bytes, a.id, a.file)).resolves.toBeDefined();
    for (const at of [0, 3, 5, 20, bytes.length - 1]) {
      const changed = Buffer.from(bytes);
      changed[at]! ^= 1;
      await expect(openPhoto(key, changed, a.id, a.file), `byte ${at}`).rejects.toThrow();
    }
    await expect(openPhoto(key, readFileSync(path.join(work.out, b.file)), a.id, a.file)).rejects.toThrow();
    await expect(openPhoto(key, bytes, b.id, a.file)).rejects.toThrow();
    await expect(openPhoto(key, bytes, a.id, b.file)).rejects.toThrow();
    await expect(openPhoto(key, bytes.subarray(0, bytes.length - 7), a.id, a.file)).rejects.toThrow();
    await expect(openPhoto(key, new Uint8Array(3), a.id, a.file)).rejects.toThrow();
  });

  test('a truncated or altered list', async () => {
    const work = await three();
    const text = readFileSync(path.join(work.out, 'index.json'), 'utf8');
    for (const length of [0, 1, 50, Math.floor(text.length / 2), text.length - 3]) expect(readIndex(text.slice(0, length))).toBeNull();
    const index = published(work);
    const key = await deriveKey(familyCode(work), index.kdf.salt, index.kdf.iterations, ['decrypt']);
    await expect(openIndex(key, { ...index, data: index.data.slice(0, -40) })).rejects.toThrow();
    await expect(openIndex(key, { ...index, kdf: { ...index.kdf, iterations: index.kdf.iterations + 1 } })).rejects.toThrow();
    expect(readIndex(JSON.stringify({ ...index, version: 2 }))).toBeNull();
    expect(readIndex(JSON.stringify({ ...index, kdf: { ...index.kdf, iterations: 1 } }))).toBeNull();
    expect(readIndex(JSON.stringify({ ...index, kdf: { ...index.kdf, iterations: 1e12 } }))).toBeNull();
  });
});

describe('nothing private is published', () => {
  const names = ['beach holiday.jpg', 'Sea and Sand.jpg', 'the garden shed.png'];
  const captions = ['Sandcastles at Brighton', 'Très chaud à l’été'];
  const words = ['2019:07:04 10:11:12', 'Secretcam Model Nine'];

  async function scanned() {
    const work = await three();
    const code = familyCode(work);
    const { salt, iterations } = published(work).kdf;
    const key = await rawKey(code, salt, iterations);
    const files = readdirSync(work.out).map((name) => ({ name, bytes: readFileSync(path.join(work.out, name)) }));
    return { files, code, key, needles: needlesFor({ code, key, names, captions, words }) };
  }

  test('the real output is clean', async () => {
    const { files, needles } = await scanned();
    expect(scanPublished(files, needles)).toEqual([]);
  });

  test('and the scan does find each thing when it is planted', async () => {
    const { files, code, key, needles } = await scanned();
    const grouped = code.match(/.{4}/g)!.join('-');
    const plants: [string, string | Buffer][] = [
      ['original name', 'Sea and Sand.jpg'],
      ['original name', 'the garden shed'],
      ['caption', 'Sandcastles at Brighton'],
      ['caption', JSON.stringify('Très chaud à l’été')],
      ['caption', Buffer.from('Sandcastles at Brighton', 'utf16le')],
      ['date or camera detail', '2019:07:04'],
      ['date or camera detail', '04/07/2019'],
      ['date or camera detail', 'Secretcam Model Nine'],
      ['metadata', 'Exif\0\0MM'],
      ['metadata', '<x:xmpmeta xmlns'],
      ['metadata', 'ICC_PROFILE'],
      ['family code', code],
      ['family code', grouped.toLowerCase()],
      ['key', key],
      ['key', key.toString('hex')],
      ['key', key.toString('base64')],
    ];
    for (const [kind, secret] of plants) {
      for (const target of [files.findIndex((f) => f.name.endsWith('.bin')), files.findIndex((f) => f.name === 'index.json')]) {
        const planted = files.map((f, i) => (i === target ? { ...f, bytes: Buffer.concat([f.bytes.subarray(0, 40), Buffer.from(secret), f.bytes.subarray(40)]) } : f));
        expect(scanPublished(planted, needles).map((f) => f.kind), `${kind} in ${files[target]!.name}`).toContain(kind);
      }
    }
    // As a file name, and as an extra field.
    expect(scanPublished([...files, { name: 'Sea and Sand.jpg', bytes: Buffer.from('x') }], needles).map((f) => f.kind)).toEqual(expect.arrayContaining(['unexpected file', 'original name']));
    const index = files.find((f) => f.name === 'index.json')!;
    const extra = { name: 'index.json', bytes: Buffer.from(JSON.stringify({ ...JSON.parse(index.bytes.toString()), count: 3 })) };
    expect(scanPublished([extra], needles).map((f) => f.kind)).toContain('unexpected field');
  });

  test('the photos never go into a backup file', () => {
    expect(BACKUP_STORES).not.toContain('photos');
  });
});
