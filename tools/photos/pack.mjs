// Builds the encrypted family photo pack. make-pack.mjs is the command; this is the work, kept apart so
// that tests can run it on folders of their own.
//
// What lives where:
//   the photo folder (outside the repo)  originals, captions.txt, family-code.txt, photo-pack.json,
//                                        preview-v<n>.html and preview-images/
//   the published folder (in the repo)   index.json and <random>.bin, all encrypted
//
// A photo keeps its id and place for life; its file name changes only when its picture or the code does.
// Nothing is written unless something has changed, and nothing at all if anything looks wrong.
import { spawn } from 'node:child_process';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { checkCode, formatCode, makeCode } from '../../src/photos/code.ts';
import { deriveKey, emptyIndexText, fromBase64, INDEX_FILE, ITERATIONS, openIndex, openPhoto, PHOTO_FILE, readIndex, sealIndex, sealPhoto, toBase64 } from '../../src/photos/format.ts';
import { needlesFor, scanPublished } from './scan.mjs';

/** A problem the person running the tool can put right. */
export class PackError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PackError';
  }
}

const PREPARE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'prepare.py');
const PICTURE = /\.(jpe?g|png|heic|heif)$/i;
const CODE_FILE = /^family-code(?:-v(\d+))?\.txt$/i;
const PREVIEW = /^preview-v(\d+)\.html$/i;
const STATE_FILE = 'photo-pack.json';
const CAPTIONS_FILE = 'captions.txt';
const TEMPORARY = /^\.writing-/;
const HARMLESS = /^(desktop\.ini|thumbs\.db|\..*|.*\.aae)$/i;

const HEIC_HELP = 'This computer can’t read HEIC. Either run: python -m pip install pillow-heif   or open the photo in Windows Photos, choose Save as, pick JPG and put that here instead.';
const REASONS = {
  heic: HEIC_HELP,
  type: 'Not a JPEG, PNG or HEIC picture, whatever its name says. Open it and save it as a JPG.',
  damaged: 'It would not open: the file may be damaged or only partly copied. Open it and save it again as a JPG.',
};

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const plainName = (name) => name.normalize('NFC').toLowerCase();
const stem = (name) => name.replace(/\.[^.]*$/, '');
const byName = (a, b) => a.name.localeCompare(b.name, 'en-GB', { numeric: true, sensitivity: 'base' }) || (a.name < b.name ? -1 : 1);

// ---------- keeping private things out of the repo ----------

/** The real place of a path, following links and junctions, even if its last parts don't exist yet. */
function realOf(target) {
  let at = path.resolve(target);
  const rest = [];
  while (!existsSync(at) && path.dirname(at) !== at) {
    rest.unshift(path.basename(at));
    at = path.dirname(at);
  }
  return path.join(realpathSync.native(at), ...rest);
}

export function isInside(child, parent) {
  const real = realOf(child);
  const top = realOf(parent);
  const relative = path.relative(top, real);
  if (relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative))) return true;
  // The same folder under another name (a mapped drive, say): compare what the disk says they are.
  if (!existsSync(top)) return false;
  const wanted = statSync(top, { bigint: true });
  if (wanted.ino === 0n) return false;
  for (let at = real; ; at = path.dirname(at)) {
    if (existsSync(at)) {
      const here = statSync(at, { bigint: true });
      if (here.ino === wanted.ino && here.dev === wanted.dev) return true;
    }
    if (path.dirname(at) === at) return false;
  }
}

// ---------- reading ----------

function readFolder(input, repo, warnings) {
  const pictures = [];
  const codes = [];
  const skipped = [];
  for (const entry of readdirSync(input, { withFileTypes: true })) {
    const full = path.join(input, entry.name);
    if (entry.isDirectory()) {
      if (!['preview-images', 'state-history'].includes(entry.name)) warnings.push(`The folder "${entry.name}" was not looked in. Only photos directly in ${input} are used.`);
      continue;
    }
    if (isInside(full, repo)) throw new PackError(`"${entry.name}" really lives inside the app's folder (it may be a link). Nothing was done.`);
    const code = CODE_FILE.exec(entry.name);
    if (code) codes.push({ name: entry.name, version: Number(code[1] ?? 1), path: full });
    else if (PICTURE.test(entry.name)) pictures.push({ name: entry.name, path: full, sha256: sha256(readFileSync(full)) });
    else if (![STATE_FILE, CAPTIONS_FILE].includes(entry.name.toLowerCase()) && !PREVIEW.test(entry.name) && !HARMLESS.test(entry.name)) {
      const video = /\.(mov|mp4|avi|m4v)$/i.test(entry.name);
      skipped.push({ name: entry.name, reason: video ? 'Videos aren’t used.' : 'Not a kind of picture this reads (JPEG, PNG or HEIC). Open it and save it as a JPG.' });
    }
  }
  return { pictures: pictures.sort(byName), codes: codes.sort((a, b) => b.version - a.version), skipped };
}

function readCode(file) {
  const line = readFileSync(file.path, 'utf8')
    .split(/\r?\n/)
    .find((l) => /^\s*[A-Za-z]{4}(?:[-\s]?[A-Za-z]{4}){4}\s*$/.test(l));
  const checked = line ? checkCode(line) : { ok: false };
  if (!checked.ok) throw new PackError(`${file.name} no longer reads as a family code. Get the old one back from an earlier version or a backup, or run again with --new-code.`);
  return { ...file, code: checked.code };
}

function readState(input) {
  const file = path.join(input, STATE_FILE);
  if (!existsSync(file)) return null;
  try {
    const state = JSON.parse(readFileSync(file, 'utf8'));
    if (state.version !== 1 || !Array.isArray(state.photos)) throw new Error('shape');
    return state;
  } catch {
    throw new PackError(`${STATE_FILE} is damaged. Get an earlier copy back from the state-history folder beside it, or from a backup.`);
  }
}

const PLACES = { left: ['x', 0.28], right: ['x', 0.72], top: ['y', 0.3], bottom: ['y', 0.7], middle: [], centre: [], center: [] };

/** "top left", "centre", or four percentages "x y w h". Null if it can't be understood. */
export function parseSubject(text) {
  const words = text.toLowerCase().split(/[\s,;%]+/).filter(Boolean);
  const round = (n) => Math.round(n * 1000) / 1000;
  if (words.length === 4 && words.every((w) => /^\d+(\.\d+)?$/.test(w))) {
    const [x, y, w, h] = words.map((n) => Number(n) / 100);
    return w > 0 && h > 0 && x + w <= 1.0001 && y + h <= 1.0001 ? { x: round(x), y: round(y), w: round(w), h: round(h) } : null;
  }
  if (words.length === 0 || words.length > 2 || !words.every((w) => Object.hasOwn(PLACES, w))) return null;
  const centre = { x: 0.5, y: 0.45 };
  for (const word of words) {
    const [axis, at] = PLACES[word];
    if (axis) centre[axis] = at;
  }
  return { x: round(centre.x - 0.2), y: round(centre.y - 0.25), w: 0.4, h: 0.5 };
}

function readCaptions(input, pictures, warnings) {
  const file = path.join(input, CAPTIONS_FILE);
  const found = new Map();
  if (!existsSync(file)) return found;
  const bytes = readFileSync(file);
  let text;
  try {
    text = bytes[0] === 0xff && bytes[1] === 0xfe ? new TextDecoder('utf-16le').decode(bytes) : new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    text = new TextDecoder('windows-1252').decode(bytes);
    warnings.push(`${CAPTIONS_FILE} isn't saved as UTF-8. Check the accents in the preview.`);
  }
  text.split(/\r?\n/).forEach((line, i) => {
    if (!line.trim() || line.trim().startsWith('#')) return;
    const [name = '', caption = '', where = ''] = line.split('|').map((part) => part.trim());
    const wanted = plainName(name);
    let matches = pictures.filter((p) => plainName(p.name) === wanted);
    if (matches.length === 0) matches = pictures.filter((p) => plainName(stem(p.name)) === wanted);
    if (matches.length !== 1) {
      warnings.push(`${CAPTIONS_FILE} line ${i + 1}: ${matches.length === 0 ? 'there is no photo called' : 'more than one photo is called'} "${name}".`);
      return;
    }
    const subject = where ? parseSubject(where) : null;
    if (where && !subject) warnings.push(`${CAPTIONS_FILE} line ${i + 1}: "${where}" isn't a place I understand (try "top left", "centre" or "30 20 40 50").`);
    found.set(matches[0].name, { caption: caption.normalize('NFC').slice(0, 200), subject });
  });
  return found;
}

// ---------- preparing pictures ----------

/** Throws unless this is a JPEG made of picture data and nothing else. */
export function assertCleanJpeg(bytes) {
  const wrong = () => new Error('The prepared picture holds more than the picture. Nothing was written.');
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw wrong();
  let at = 2;
  while (at < bytes.length) {
    if (bytes[at] !== 0xff) throw wrong();
    const marker = bytes[at + 1];
    if (marker === 0xd9) {
      if (at + 2 !== bytes.length) throw wrong();
      return;
    }
    // Only the plain JFIF header, tables, the frame and the scans. No EXIF, XMP, profiles or comments.
    if (![0xe0, 0xdb, 0xc0, 0xc1, 0xc2, 0xc4, 0xda, 0xdd].includes(marker)) throw wrong();
    const length = (bytes[at + 2] << 8) | bytes[at + 3];
    if (marker === 0xe0 && (length !== 16 || Buffer.from(bytes.subarray(at + 4, at + 9)).toString('latin1') !== 'JFIF\0')) throw wrong();
    at += 2 + length;
    if (marker !== 0xda) continue;
    // The scan's own data runs up to the next marker; FF00 and restart markers belong to it.
    while (at + 1 < bytes.length && !(bytes[at] === 0xff && bytes[at + 1] !== 0x00 && bytes[at + 1] !== 0xff && !(bytes[at + 1] >= 0xd0 && bytes[at + 1] <= 0xd7))) at++;
  }
  throw wrong();
}

function runPython(command, files, onResult) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, [PREPARE], { cwd: path.dirname(PREPARE), stdio: ['pipe', 'pipe', 'pipe'] });
    let errors = '';
    let count = 0;
    child.on('error', reject);
    child.stderr.on('data', (chunk) => (errors += chunk));
    createInterface({ input: child.stdout }).on('line', (line) => onResult(count++, JSON.parse(line)));
    child.stdin.on('error', () => undefined);
    child.stdin.end(JSON.stringify({ files }));
    child.on('close', (status) => {
      if (errors.includes('NO_PILLOW')) reject(new PackError('Python’s picture library is missing. Run: python -m pip install pillow'));
      else if (status !== 0 || count !== files.length) reject(new PackError(`Preparing the pictures stopped early.\n${errors.slice(-800)}`));
      else resolve();
    });
  });
}

/** `files` are full paths. Resolves with one result for each, in order. */
export async function prepareWithPython(files, log) {
  const results = [];
  const collect = (i, result) => {
    results[i] = result.ok ? { ...result, jpeg: Buffer.from(result.jpeg, 'base64') } : result;
    log(`  Prepared ${i + 1} of ${files.length}`);
  };
  try {
    await runPython('python', files, collect);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    await runPython('python3', files, collect);
  }
  return results;
}

// ---------- writing ----------

/** All of the file or none of it. */
function writeWhole(file, data) {
  const temporary = path.join(path.dirname(file), `.writing-${randomBytes(6).toString('hex')}`);
  writeFileSync(temporary, data);
  for (let attempt = 1; ; attempt++) {
    try {
      renameSync(temporary, file);
      return;
    } catch (error) {
      // A syncing program or virus checker may hold the old file for a moment.
      if (attempt >= 20) {
        rmSync(temporary, { force: true });
        throw error;
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
  }
}

function writeState(input, state) {
  const file = path.join(input, STATE_FILE);
  const text = `${JSON.stringify(state, null, 1)}\n`;
  if (existsSync(file)) {
    if (readFileSync(file, 'utf8') === text) return false;
    const history = path.join(input, 'state-history');
    mkdirSync(history, { recursive: true });
    copyFileSync(file, path.join(history, `photo-pack-${String(readdirSync(history).length + 1).padStart(3, '0')}-${randomBytes(2).toString('hex')}.json`));
  }
  writeWhole(file, text);
  return true;
}

const escapeHtml = (text) => text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** A page showing exactly what will be seen on the iPad. Written beside the originals, never published. */
function writePreview(input, shown, removed, skipped) {
  const images = path.join(input, 'preview-images');
  mkdirSync(images, { recursive: true });
  for (const { file, image } of shown) {
    const target = path.join(images, `${stem(file)}.jpg`);
    if (!existsSync(target)) writeFileSync(target, image);
  }
  const version = 1 + Math.max(0, ...readdirSync(input).map((n) => Number(PREVIEW.exec(n)?.[1] ?? 0)));
  const box = (s) => (s ? `<span class="where" style="left:${s.x * 100}%;top:${s.y * 100}%;width:${s.w * 100}%;height:${s.h * 100}%"></span>` : '');
  const cards = shown.map(
    (p, i) =>
      `<figure><div class="frame"><img loading="lazy" src="preview-images/${stem(p.file)}.jpg" alt="">${box(p.subject)}</div><figcaption><b>${i + 1}. ${escapeHtml(p.caption ?? '(no caption)')}</b><br>${escapeHtml(p.name)} &middot; ${p.width} &times; ${p.height} &middot; ${Math.round(p.image.length / 1024)} KB</figcaption></figure>`,
  );
  const list = (title, lines) => (lines.length ? `<h2>${title}</h2><ul>${lines.map((l) => `<li>${escapeHtml(l)}</li>`).join('')}</ul>` : '');
  const page = `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><title>Family photos preview ${version}</title><style>
body{font-family:system-ui,sans-serif;background:#f7f0e2;color:#22302a;margin:24px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:20px}
figure{margin:0;background:#fffdf7;padding:10px;border-radius:12px}
.frame{position:relative}img{display:block;width:100%;height:auto}
.where{position:absolute;border:3px dashed #f2c14e;box-shadow:0 0 0 1px #12301f}
</style></head><body>
<h1>${shown.length} family photo${shown.length === 1 ? '' : 's'}, in the order they will be uncovered</h1>
<p>Check each is the right way up and has the right caption. A dashed box is where you said the subject is; it is uncovered last. This page is only on your computer.</p>
<div class="grid">${cards.join('\n')}</div>
${list('Taken down', removed)}${list('Left out', skipped.map((s) => `${s.name}: ${s.reason}`))}
</body></html>
`;
  const file = path.join(input, `preview-v${version}.html`);
  writeFileSync(file, page, { flag: 'wx' });
  return file;
}

const codeFileText = (code) => `The Games Drawer: family code

${formatCode(code)}

Give this to the people who should see the family photos, and to nobody else. Anyone who has it can
open every photo you publish. Keep this file here: adding photos later needs it.
`;

// ---------- the whole job ----------

export async function makePack({ input, out, repo, remove = false, newCode = false, prepare = prepareWithPython, log = () => {} }) {
  const warnings = [];
  if (!existsSync(input) || !statSync(input).isDirectory()) throw new PackError(`There is no folder ${input}.`);
  if (isInside(input, repo)) throw new PackError('The photo folder is inside the app’s folder, which is public. Keep originals and the family code outside it. Nothing was done.');
  if (isInside(repo, input)) throw new PackError('The photo folder contains the app’s folder. Choose a folder that holds only the photos. Nothing was done.');
  if (isInside(out, input) || isInside(input, out)) throw new PackError('The photo folder and the published folder must be apart. Nothing was done.');

  const { pictures, codes, skipped } = readFolder(input, repo, warnings);
  const outNames = existsSync(out) ? readdirSync(out) : [];
  const strangers = outNames.filter((n) => n !== INDEX_FILE && !PHOTO_FILE.test(n) && !TEMPORARY.test(n));
  if (strangers.length) throw new PackError(`${out} holds files this tool did not make, and they would be published: ${strangers.join(', ')}. Move them out, then run again.`);

  const state = readState(input);
  const published = outNames.includes(INDEX_FILE) ? readIndex(readFileSync(path.join(out, INDEX_FILE), 'utf8')) : { kind: 'empty' };

  // Which of our codes opens what is already published?
  const known = codes.flatMap((file, i) => (i === 0 && !newCode ? [readCode(file)] : tryRead(file)));
  let opened = null;
  if (published?.kind === 'pack') {
    const { salt, iterations } = published.index.kdf;
    for (const [i, file] of known.entries()) {
      const key = await deriveKey(file.code, salt, iterations, ['decrypt']);
      try {
        opened = { i, key, pack: await openIndex(key, published.index), salt, iterations };
        break;
      } catch {
        // Not this one.
      }
    }
    if (!opened && !newCode) {
      throw new PackError(
        `${known.length ? 'The family code here does not open the photos already published (or their list is damaged)' : `Photos are already published, but there is no family-code.txt in ${input}`}. Get the right file back from an earlier version or a backup, undo changes to public/photos with git, or run again with --new-code to start afresh with a new code.`,
      );
    }
  } else if (published === null && !newCode) {
    if (!state?.photos.length) throw new PackError('public/photos/index.json is damaged. Put it back with git, then run again.');
    warnings.push('The published list of photos was damaged. It has been made again.');
  }

  // Every photo there has ever been: what we noted last time, plus anything published that we hadn't.
  const before = new Map();
  if (opened) {
    for (const p of opened.pack.photos) before.set(p.id, { ...p, removed: false });
    for (const p of opened.pack.retired) before.set(p.id, { ...p, removed: true });
  }
  const records = (state?.photos ?? []).map((r) => ({ ...r }));
  for (const record of records) {
    const there = before.get(record.id);
    if (there?.file) Object.assign(record, { file: there.file, width: there.width, height: there.height });
  }
  for (const [id, p] of before) {
    if (!records.some((r) => r.id === id)) records.push({ id, name: null, sha256: p.source, file: p.file, width: p.width, height: p.height, removed: p.removed });
  }

  // Match the files in the folder to them: same name and picture, then same picture (renamed), then
  // same name (edited).
  const match = new Map();
  const taken = new Set();
  const pass = (test) => {
    for (const record of records) {
      if (match.has(record)) continue;
      const picture = pictures.find((p) => !taken.has(p) && test(record, p));
      if (picture) {
        match.set(record, picture);
        taken.add(picture);
      }
    }
  };
  const sameName = (r, p) => r.name !== null && plainName(r.name) === plainName(p.name);
  pass((r, p) => sameName(r, p) && r.sha256 === p.sha256);
  pass((r, p) => r.sha256 === p.sha256);
  pass((r, p) => !r.removed && sameName(r, p));

  const missing = records.filter((r) => !r.removed && !match.has(r));
  if (missing.length && !remove) {
    throw new PackError(
      `These published photos are no longer in ${input}:\n${missing.map((r) => `  - ${r.name ?? `(one published earlier, ${r.width} x ${r.height})`}`).join('\n')}\nPut them back, or, to take them down from the app, run again with --remove. Nothing was changed.`,
    );
  }

  const fresh = [];
  const seen = new Map([...match].map(([, p]) => [p.sha256, p.name]));
  for (const picture of pictures) {
    if (taken.has(picture)) continue;
    if (seen.has(picture.sha256)) skipped.push({ name: picture.name, reason: `The same picture as ${seen.get(picture.sha256)}.` });
    else {
      seen.set(picture.sha256, picture.name);
      fresh.push(picture);
    }
  }

  const empty = { changed: false, added: [], updated: [], removed: [], restored: [], skipped, warnings, preview: null, codeFile: known[0]?.path ?? null };
  if (records.length === 0 && fresh.length === 0) return empty;

  // ----- the code and key -----
  const rekey = newCode || (opened !== null && opened.i > 0);
  let code = known[0]?.code;
  let codeName = known[0]?.name;
  let newCodeFile = null;
  if (newCode || !code) {
    const version = 1 + Math.max(0, ...codes.map((c) => c.version));
    codeName = version === 1 ? 'family-code.txt' : `family-code-v${version}.txt`;
    code = makeCode((n) => randomInt(n));
    newCodeFile = path.join(input, codeName);
  }
  let salt;
  let iterations;
  if (opened && opened.i === 0 && !newCode) ({ salt, iterations } = opened);
  else if (!newCodeFile && state?.codeFile === codeName) ({ salt, iterations } = state);
  else [salt, iterations] = [toBase64(randomBytes(16)), ITERATIONS];
  const key = await deriveKey(code, salt, iterations, ['encrypt', 'decrypt']);

  // ----- what needs doing to each -----
  /** The published picture, if it is there and sound. */
  const current = async (record) => {
    if (!opened || !record.file) return null;
    const file = path.join(out, record.file);
    if (!existsSync(file)) return null;
    try {
      return await openPhoto(opened.key, readFileSync(file), record.id, record.file);
    } catch {
      return null;
    }
  };
  const captions = readCaptions(input, pictures, warnings);
  const jobs = [];
  for (const record of records) {
    const picture = match.get(record);
    if (!picture) continue;
    const image = await current(record);
    const edited = record.sha256 !== picture.sha256;
    jobs.push({ record, picture, image, needed: edited || image === null, edited });
  }
  for (const picture of fresh) jobs.push({ record: null, picture, image: null, needed: true, edited: false });

  const toPrepare = jobs.filter((job) => job.needed);
  if (toPrepare.length) log(`Preparing ${toPrepare.length} picture${toPrepare.length === 1 ? '' : 's'}...`);
  const prepared = toPrepare.length ? await prepare(toPrepare.map((job) => job.picture.path), log) : [];
  toPrepare.forEach((job, i) => (job.result = prepared[i]));

  const added = [];
  const updated = [];
  const restored = [];
  const removed = missing.map((r) => r.name ?? '(published earlier)');
  const words = [];
  const files = new Map();
  const images = new Map();
  for (const record of missing) record.removed = true;

  for (const job of jobs) {
    const { picture, result } = job;
    let { record, image } = job;
    let renewed = false;
    if (result && !result.ok) {
      const reason = REASONS[result.reason] ?? REASONS.damaged;
      if (!record) {
        skipped.push({ name: picture.name, reason });
        continue;
      }
      if (image === null) throw new PackError(`${picture.name}: ${reason}\nIt is already published, so nothing was changed.`);
      warnings.push(`${picture.name} has changed but would not open, so the version already published is kept. ${reason}`);
    } else if (result) {
      assertCleanJpeg(result.jpeg);
      words.push(...(result.words ?? []));
      image = result.jpeg;
      renewed = true;
      if (record) {
        if (job.edited) updated.push(picture.name);
        record.sha256 = picture.sha256;
      } else {
        record = { id: `f-${randomBytes(8).toString('hex')}`, name: picture.name, sha256: picture.sha256, removed: false };
        records.push(record);
        added.push(picture.name);
      }
      record.width = result.width;
      record.height = result.height;
    }
    if (record.removed) restored.push(picture.name);
    record.removed = false;
    record.name = picture.name;
    if (renewed || rekey || !record.file) {
      record.file = `${randomBytes(16).toString('hex')}.bin`;
      files.set(record.file, await sealPhoto(key, record.id, record.file, image));
    }
    images.set(record.id, image);
  }

  if (records.length === 0) return empty;

  const pack = { photos: [], retired: [] };
  const shown = [];
  for (const record of records) {
    const { id, file, width, height } = record;
    if (record.removed) {
      pack.retired.push({ id, width, height, source: record.sha256 });
      continue;
    }
    const { caption, subject } = captions.get(record.name) ?? {};
    const entry = { id, file, width, height, ...(subject ? { subject } : {}), ...(caption ? { caption } : {}), source: record.sha256 };
    pack.photos.push(entry);
    shown.push({ ...entry, name: record.name, image: images.get(id) });
  }

  const samePack = opened && !rekey && JSON.stringify(opened.pack) === JSON.stringify(pack);
  const indexText = samePack ? readFileSync(path.join(out, INDEX_FILE), 'utf8') : await sealIndex(key, salt, iterations, pack);

  // ----- a last look at everything that will be published -----
  const wanted = new Set(pack.photos.map((p) => p.file));
  const outgoing = [{ name: INDEX_FILE, bytes: Buffer.from(indexText) }, ...[...wanted].map((name) => ({ name, bytes: files.get(name) ?? readFileSync(path.join(out, name)) }))];
  const raw = await rawKey(code, salt, iterations);
  const findings = scanPublished(outgoing, needlesFor({ code, key: raw, names: records.flatMap((r) => (r.name ? [r.name] : [])), captions: pack.photos.flatMap((p) => (p.caption ? [p.caption] : [])), words }));
  if (findings.length) throw new PackError(`Something private would have been published, so nothing was written:\n${findings.map((f) => `  - ${f.kind} in ${f.file}`).join('\n')}`);

  // ----- write: the code first, then photos, then the list, and only then take old files away -----
  mkdirSync(out, { recursive: true });
  for (const name of outNames.filter((n) => TEMPORARY.test(n))) rmSync(path.join(out, name), { force: true });
  if (newCodeFile) writeFileSync(newCodeFile, codeFileText(code), { flag: 'wx' });
  for (const [name, bytes] of files) writeWhole(path.join(out, name), bytes);
  let changed = files.size > 0;
  if (!samePack) {
    writeWhole(path.join(out, INDEX_FILE), indexText);
    changed = true;
  }
  for (const name of readdirSync(out)) {
    if (PHOTO_FILE.test(name) && !wanted.has(name)) {
      rmSync(path.join(out, name));
      changed = true;
    }
  }
  const stateChanged = writeState(input, {
    version: 1,
    codeFile: codeName,
    salt,
    iterations,
    photos: records.map(({ id, name, sha256: hash, file, width, height, removed: gone }) => ({ id, name, sha256: hash, file, width, height, removed: gone })),
  });
  const hasPreview = readdirSync(input).some((n) => PREVIEW.test(n));
  const preview = changed || stateChanged || !hasPreview ? writePreview(input, shown, records.filter((r) => r.removed).map((r) => r.name ?? '(published earlier)'), skipped) : null;

  return { changed, added, updated, removed, restored, skipped, warnings, preview, codeFile: path.join(input, codeName), total: pack.photos.length, rekeyed: rekey && opened !== null };
}

/** An older code file, or any with --new-code, may be unreadable without that being an obstacle. */
function tryRead(file) {
  try {
    return [readCode(file)];
  } catch {
    return [];
  }
}

/** The key's own bytes, only so that the scan can look for them. */
export async function rawKey(code, salt, iterations) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveBits']);
  return Buffer.from(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: fromBase64(salt), iterations }, base, 256));
}

export { emptyIndexText };
