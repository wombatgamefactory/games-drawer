// The real picture preparation. Needs Python with Pillow; skipped without it. What comes out is checked
// with readers that had no part in writing it: a marker reader written here, and on Windows the system's
// own image library.
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { prepareWithPython } from '../../tools/photos/pack.mjs';
import type { PackResult } from '../../tools/photos/pack.mjs';
import { drawPictures, fingerprint, hasPillow, opened, picture, run, workspace } from './helpers';
import type { Workspace } from './helpers';

/** The kinds of segment in a JPEG, up to the first scan. */
function segments(jpeg: Buffer): number[] {
  const found: number[] = [];
  for (let at = 2; at < jpeg.length; at += 2 + jpeg.readUInt16BE(at + 2)) {
    found.push(jpeg[at + 1]!);
    if (jpeg[at + 1] === 0xda) break;
  }
  return found;
}

function size(jpeg: Buffer): [number, number] {
  for (let at = 2; at < jpeg.length; at += 2 + jpeg.readUInt16BE(at + 2)) {
    if ([0xc0, 0xc1, 0xc2].includes(jpeg[at + 1]!)) return [jpeg.readUInt16BE(at + 7), jpeg.readUInt16BE(at + 5)];
  }
  throw new Error('no frame');
}

/** Windows' own reader (GDI+): the EXIF tag numbers it finds, and the colour of one pixel. */
function windowsSees(file: string, x = 0, y = 0): { tags: number[]; pixel: number[] } {
  const script = `Add-Type -AssemblyName System.Drawing
$image = [System.Drawing.Bitmap]::FromFile($env:GD_IMAGE)
$p = $image.GetPixel([int]$env:GD_X, [int]$env:GD_Y)
"$($image.PropertyIdList -join ',');$($p.R),$($p.G),$($p.B)"
$image.Dispose()`;
  const run = spawnSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8', env: { ...process.env, GD_IMAGE: file, GD_X: String(x), GD_Y: String(y) } });
  if (run.status !== 0) throw new Error(run.stderr);
  const [tags = '', pixel = ''] = run.stdout.trim().split(';');
  return { tags: tags.split(',').filter(Boolean).map(Number), pixel: pixel.split(',').map(Number) };
}

/** EXIF and GPS tags; the 0x50xx numbers are GDI+'s own notes about any JPEG. */
const exifTags = (tags: number[]) => tags.filter((tag) => tag < 0x5000 || tag >= 0x8000);

describe.skipIf(!hasPillow())('preparing real pictures', () => {
  let work: Workspace;
  let result: PackResult;
  const pictures = new Map<string, Buffer>();
  const captions = new Map<string, string>();

  beforeAll(async () => {
    work = workspace();
    drawPictures(work.input);
    result = await run(work, { prepare: prepareWithPython });
    const { key, pack } = await opened(work);
    const state = JSON.parse(readFileSync(path.join(work.input, 'photo-pack.json'), 'utf8')) as { photos: { id: string; name: string }[] };
    for (const photo of pack.photos) {
      const name = state.photos.find((p) => p.id === photo.id)!.name;
      pictures.set(name, await picture(work, key, photo.id, photo.file));
      captions.set(name, photo.caption ?? '');
    }
  }, 120_000);
  afterAll(() => rmSync(work.root, { recursive: true, force: true }));

  const heicThere = () => readdirSync(work.input).includes('04 from the phone.heic');

  test('awkward names are taken, in name order; the broken file and the video are named as left out', () => {
    expect([...pictures.keys()]).toEqual(["01 Kite & Gull's 8th (Brighton Pier).JPG", '02 crème-brûlée ü.jpeg', '03 holiday   snap.png', ...(heicThere() ? ['04 from the phone.heic'] : [])]);
    expect(result.skipped.map((s) => s.name).sort()).toEqual(['broken photo.jpg', 'clip of the dog.mov']);
    expect(result.warnings.join('\n')).toContain('not there.jpg');
  });

  test('captions with accents arrive exactly', () => {
    expect([...captions.values()].slice(0, 3)).toEqual(['Kites over the pier at Brighton — what a day!', 'Crème brûlée à la plage, été', 'Holidaying in Zürich']);
  });

  test('nothing but the picture: no EXIF, XMP, colour profile, comment or thumbnail', () => {
    for (const [name, jpeg] of pictures) {
      expect(segments(jpeg).filter((m) => ![0xe0, 0xdb, 0xc0, 0xc2, 0xc4, 0xda, 0xdd].includes(m)), name).toEqual([]);
      const text = jpeg.toString('latin1');
      for (const secret of ['Exif', 'Secretcam', '2019:07:04', 'Hidden Street', 'xmpmeta', 'ICC_PROFILE', 'Secret comment', 'Private Photographer']) {
        expect(text, `${secret} in ${name}`).not.toContain(secret);
      }
      expect(jpeg.subarray(-2)).toEqual(Buffer.from([0xff, 0xd9]));
    }
  });

  test.skipIf(process.platform !== 'win32')('Windows’ own reader finds GPS in the original and nothing in the output', () => {
    const original = windowsSees(path.join(work.input, "01 Kite & Gull's 8th (Brighton Pier).JPG"));
    expect(original.tags).toEqual(expect.arrayContaining([1, 2, 3, 4, 271, 272])); // GPS, make, model
    let i = 0;
    for (const [name, jpeg] of pictures) {
      const file = path.join(work.root, `out-${i++}.jpg`);
      writeFileSync(file, jpeg);
      expect(exifTags(windowsSees(file).tags), name).toEqual([]);
    }
  }, 90_000);

  test('sized for an iPad and a few hundred kilobytes', () => {
    expect(size(pictures.get("01 Kite & Gull's 8th (Brighton Pier).JPG")!)).toEqual([2000, 1500]);
    expect(size(pictures.get('03 holiday   snap.png')!)).toEqual([900, 700]); // never made bigger
    for (const jpeg of pictures.values()) expect(jpeg.length).toBeLessThan(700_000);
  });

  test.skipIf(process.platform !== 'win32')('a sideways portrait comes out upright', () => {
    const jpeg = pictures.get('02 crème-brûlée ü.jpeg')!;
    expect(size(jpeg)).toEqual([1333, 2000]);
    const file = path.join(work.root, 'upright.jpg');
    writeFileSync(file, jpeg);
    const [r, g, b] = windowsSees(file, 1333 - 100, 100).pixel;
    expect(r).toBeGreaterThan(170);
    expect(g! + b!).toBeLessThan(110);
    expect(windowsSees(file, 100, 100).pixel[2]).toBeGreaterThan(120); // and blue at the top left
  }, 60_000);

  test('running again changes nothing', async () => {
    const before = fingerprint(work.root);
    const again = await run(work, {
      prepare: async () => {
        throw new Error('nothing should need preparing');
      },
    }).catch((error: unknown) => error as Error);
    // The broken file is still new to it, so it is the one thing tried again.
    expect(String(again)).toContain('nothing should need preparing');
    const real = await run(work, { prepare: prepareWithPython });
    expect(real.changed).toBe(false);
    expect(fingerprint(work.root)).toEqual(before);
  }, 60_000);
});
