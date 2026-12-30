// The publication check. Fails if anything that shouldn't be public is in the repo or in the built site.
//
//   node tests/qa/sweep.mjs                 checks this repo and dist/ (run `npm run build` first)
//   node tests/qa/sweep.mjs --no-site       the repo only
//   node tests/qa/sweep.mjs --repo <folder> --site <folder>
//
// It reads every file git would publish (tracked, or new and not ignored) and every file of the built
// site, names and contents. It exits 0 when clean, 1 with a list of findings, and 2 if it couldn't look.
//
// Some patterns below are written with one letter in [brackets], and a few words are kept in base64, so
// that this file doesn't contain the very things it looks for and can be checked like any other.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const option = (name) => {
  const at = args.indexOf(name);
  return at < 0 ? undefined : args[at + 1];
};
const repo = path.resolve(option('--repo') ?? path.join(here, '../..'));
const site = args.includes('--no-site') ? null : path.resolve(option('--site') ?? path.join(repo, 'dist'));

// ---------- what is allowed ----------

/** The only address that may appear. */
const EMAIL = 'info@wombatgamefactory.com';
/** Files over this size fail, unless named here (paths from the repo or the site). */
const LARGEST = 500 * 1024;
const LARGE_ALLOWED = [];
/** Hosts the built site may name: XML namespaces (never fetched) and its own address. */
const HOSTS = new Set(['www.w3.org', 'www.wombatgamefactory.com']);
/** Where pictures may be. Anything else that is a picture could be a photo of somebody. */
const PICTURES = {
  repo: [/^public\/icons\/icon-[a-z0-9-]+\.png$/, /^public\/starter\/[a-z0-9-]+\.webp$/, /^src\/cards\/art\/[AJQK][CDHS]\.webp$/],
  site: [/^icons\/icon-[a-z0-9-]+\.png$/, /^starter\/[a-z0-9-]+\.webp$/, /^assets\/[AJQK][CDHS]-[A-Za-z0-9_-]+\.webp$/],
};

const word = (base64) => Buffer.from(base64, 'base64').toString('utf8');
const DICE_GAMES =
  'eWEoPzpjP2gpP3Q/W3N6XXsxLDJ9KD86ZWUrfGllfGV5KXx5YWh0W3N6XXsxLDJ9ZXx5YWg/dFtzel17MSwyfVt5aV0oPyFbYS16XSl8a25pZmZlbHxxd2l4fCg/OnF1fGt3fGt2KWl4ezEsMn0oPyFbYS16XSl8cXdbaXldY2tzezEsMn0oPyFbYS16XSk=';

// ---------- the rules for text ----------

/** `why` is shown with each finding. Every pattern is global. */
const TEXT_RULES = [
  { rule: 'windows-path', why: 'a path on somebody’s computer', find: /(?<![A-Za-z0-9])[A-Za-z]:(?:\\{1,2}|\/)(?![\\/])[\w .$()~-]{2,}(?:\\{1,2}|\/)/g },
  { rule: 'windows-path', why: 'a path on somebody’s computer', find: /[\\/](?:Dro[p]box|App[D]ata)[\\/]|[A-Za-z]:\\{1,2}Use[r]s\b|\/Use[r]s\/[A-Za-z]/g },
  { rule: 'internal-document', why: 'the name of a document that isn’t published', find: /(?:rules[-_]spec|reward[-_]design|reward[-_]pace|architectur[e][-_]v|project[-_]brief|rules[-_]audit|games[-_]drawer[-_]build|dice[-_]rules|qa[-_]report|ipad[-_]check|adding[-_]family[-_]photos)(?![A-Za-z])/gi },
  { rule: 'working-title', why: 'the working title', find: new RegExp(`${word('cGFyZW4=')}t[\\W_]{0,3}${word('dHJhcA==')}`, 'gi') },
  // The two published dice games, and spellings that sound like them.
  { rule: 'dice-game-name', why: 'the name of a published game', find: new RegExp(word(DICE_GAMES), 'gi') },
  // Words that would say who the people on the court cards are.
  {
    rule: 'family-words',
    why: 'words that point to family',
    find: /\b(?:grand(?:m[a]|p[a]|m[o]ther|f[a]ther|par[e]nts?|child(?:ren)?|s[o]n|daught[e]r|d[a]d|-?p[èe]re|-?m[èe]re)|g[r]anny|n[a]nna|n[a]na|m[u]m|m[u]mmy|d[a]d|d[a]ddy|m[o]ther|f[a]ther|au[n]t(?:ie|y)?|un[c]le|cous[i]n|nie[c]e|neph[e]w|husb[a]nd|wif[e]|daught[e]r|s[o]n-in-la[w]|in-la[w]s?)\b|\b[N]an (?:&|and) Pop\b|\b(?:his|her|my|our|your|the|[A-Z][a-z]+[’']s) par[e]nts\b/gi,
  },
  {
    rule: 'family-words',
    why: 'ties the pictures on the court cards to relations',
    find: /(?:famil[y]|relativ[e]s?)[^\n]{0,80}?(?:court card|portrai[t]|card art|cards\/art|face cards?|\b(?:Jacks?, Quee[n]s))|(?:court card|portrai[t]|card art|face cards?)[^\n]{0,80}?(?:famil[y]|relativ[e])/gi,
  },
  { rule: 'secret', why: 'looks like a key or token', find: /-----BEGIN [A-Z ]*PRIVAT[E] KEY-----|\bAKI[A][0-9A-Z]{16}\b|\bg[h][pousr]_[A-Za-z0-9]{30,}|\bgithub_pa[t]_[A-Za-z0-9_]{30,}|\bAIz[a][0-9A-Za-z_-]{35}|\bsk-(?:an[t]-|pro[j]-)?[A-Za-z0-9_-]{24,}|\bxo[x][baprs]-[A-Za-z0-9-]{10,}|\bey[J][A-Za-z0-9_-]{10,}\.ey[J][A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g },
  { rule: 'secret', why: 'a key, password or token written out', find: /\b(?:api[_-]?key|client[_-]?secret|secret[_-]?key|access[_-]?token|auth[_-]?token|password|passwd|family[_-]?code)["']?\s*[:=]\s*["'`](?=[A-Za-z0-9+/_=-]*\d)(?=[A-Za-z0-9+/_=-]*[A-Za-z])[A-Za-z0-9+/_=-]{16,}["'`]/gi },
  { rule: 'photo-data', why: 'a photograph written into a text file', find: /data:image\/(?:jpe?g|png|webp|heic);base6[4],[A-Za-z0-9+/]{100,}/g },
];

/** Every email address but ours. */
// The look-behind keeps this quick on a long run of letters with no @ in it, as in a built file.
const EMAILS = /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]{1,64}@(?:[A-Za-z0-9-]{1,63}\.)+[A-Za-z]{2,}/g;
const NOT_EMAILS = /\.(?:png|jpe?g|webp|svg|gif)$/i;

/** The one credit that may name anyone. */
const CREDIT = /(?:©|\(c\)|Copyright(?: \(c\))?) ?(?:2026 )?Dea[n] Morri[s]/g;
const NAMES = /\b(?:Dea[n]|Morri[s])\b/g;

// The family code: five groups of four letters whose last two letters check the rest (src/photos/code.ts).
const ALPHABET = 'ABCDEFGHJKLMNOPRSTVWXYZ';
function isFamilyCode(text) {
  const values = [...text.toUpperCase().replace(/[^A-Z]/g, '')].map((c) => ALPHABET.indexOf(c));
  if (values.length !== 20 || values.includes(-1) || new Set(values).size < 5) return false;
  const mod = (n) => ((n % 23) + 23) % 23;
  return mod(values.reduce((sum, v) => sum + v, 0)) === 0 && mod(values.reduce((sum, v, i) => sum + v * (i + 1), 0)) === 0;
}
const CODES = /\b(?:[A-Za-z]{4}[- ]){4}[A-Za-z]{4}\b|\b[A-HJ-PR-TV-Z]{20}\b/g;

const URLS = /\b(?:https?|wss?):\/\/([A-Za-z0-9.-]+\.[A-Za-z]{2,}|\d{1,3}(?:\.\d{1,3}){3})[^\s"'`<>\\)]*/g;
/** In source files, only what would be fetched: comments may cite a web page. */
const LOADS = /(?:\b(?:src|href|action)\s*=\s*["']?|\burl\(\s*["']?|@import\s+["']|\b(?:fetch|import|importScripts|new URL|new WebSocket|new EventSource|sendBeacon)\s*\(\s*["'`]|\bfrom\s+["'])((?:https?:|wss?:)?\/\/[A-Za-z0-9.-]+\.[A-Za-z]{2,}[^\s"'`)<>]*)/g;

// ---------- looking ----------

const findings = [];
const add = (where, rule, why, sample) => findings.push({ where, rule, why, sample });
const short = (text) => (text.length > 70 ? `${text.slice(0, 70)}…` : text);

function walk(folder, base = folder) {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(folder, entry.name);
    if (entry.isDirectory()) return ['node_modules', '.git', 'dist', 'test-output'].includes(entry.name) && folder === base ? [] : walk(full, base);
    return [path.relative(base, full).replaceAll('\\', '/')];
  });
}

/** What git would publish: tracked files, and new ones that aren't ignored. */
function repoFiles() {
  if (!existsSync(path.join(repo, '.git'))) return walk(repo);
  const listed = execFileSync('git', ['-C', repo, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8', maxBuffer: 1 << 26 });
  return listed.split('\0').filter((file) => file && existsSync(path.join(repo, file)));
}

const PICTURE_FILE = /\.(?:jpe?g|png|webp|gif|heic|heif|tiff?|bmp|avif|dng|raw)$/i;
const BINARY = /\.(?:png|webp|jpe?g|gif|ico|bin|heic|woff2?|zip|pdf)$/i;
const PRIVATE_NAME = /(?:^|\/)(?:\.env(?:\.[\w-]+)?|id_rsa[^/]*|[^/]*\.(?:pem|p12|pfx|key|keystore)|family-code[^/]*\.txt|photo-pack\.json|captions\.txt|preview-v\d+\.html|games-drawer-(?:copy|report)-[^/]*)$/i;

/** The words in a file that isn't text: long runs of printable characters. */
const wordsIn = (bytes) => (bytes.toString('latin1').match(/[\x20-\x7e]{16,}/g) ?? []).join('\n');

function checkText(where, text, { built, source }) {
  for (const { rule, why, find } of TEXT_RULES) {
    for (const match of text.matchAll(find)) add(where, rule, why, short(match[0]));
  }
  for (const [address] of text.matchAll(EMAILS)) {
    if (address.toLowerCase() !== EMAIL && !NOT_EMAILS.test(address)) add(where, 'email', 'an address that isn’t ours', address);
  }
  for (const [name] of text.replace(CREDIT, '').matchAll(NAMES)) add(where, 'name', 'a name outside the copyright line', name);
  for (const [code] of text.matchAll(CODES)) {
    if (isFamilyCode(code)) add(where, 'family-code', 'reads as a real family code', `${code.slice(0, 4)}…`);
  }
  if (built) {
    for (const [url, host] of text.matchAll(URLS)) {
      if (!HOSTS.has(host.toLowerCase())) add(where, 'other-site', 'another site’s address in the built app', short(url));
    }
  }
  if (built || source) {
    for (const [, url] of text.matchAll(LOADS)) {
      const host = url.replace(/^(?:https?:|wss?:)?\/\//, '').split(/[/?#]/)[0];
      if (!HOSTS.has(host.toLowerCase())) add(where, 'other-site', 'something loaded from another site', short(url));
    }
  }
}

/** A picture must be where pictures belong and carry nothing about where or when it was made. */
function checkPicture(where, file, bytes, kind) {
  if (!PICTURES[kind].some((allowed) => allowed.test(file))) add(where, 'photo-data', 'a picture where none belongs', file);
  const text = bytes.toString('latin1');
  for (const mark of ['Exif\0\0', 'http://ns.adobe.com/', '<x:xmpmeta', 'Photoshop 3.0', 'GPSLatitude']) {
    if (text.includes(mark)) add(where, 'photo-data', 'a picture with details of the camera or the place', mark.replace(/\0/g, ''));
  }
  // WebP keeps them in chunks of their own; PNG in eXIf and text chunks.
  if (bytes.subarray(0, 4).toString('latin1') === 'RIFF') {
    for (let at = 12; at + 8 <= bytes.length; ) {
      const chunk = bytes.subarray(at, at + 4).toString('latin1');
      if (chunk === 'EXIF' || chunk === 'XMP ') add(where, 'photo-data', 'a picture with details of the camera or the place', chunk);
      const size = bytes.readUInt32LE(at + 4);
      at += 8 + size + (size % 2);
    }
  }
  if (text.startsWith('\x89PNG')) {
    for (let at = 8; at + 8 <= bytes.length; ) {
      const size = bytes.readUInt32BE(at);
      const chunk = bytes.subarray(at + 4, at + 8).toString('latin1');
      if (['eXIf', 'tEXt', 'iTXt', 'zTXt'].includes(chunk)) add(where, 'photo-data', 'a picture with words or camera details inside', chunk);
      at += 12 + size;
    }
  }
}

/** The published family photos: the list and the sealed files, and nothing readable. */
function checkPack(where, file, bytes) {
  const name = file.split('/').pop();
  if (name === 'index.json') {
    let index;
    try {
      index = JSON.parse(bytes.toString('utf8'));
    } catch {
      return add(where, 'photo-data', 'the photo list isn’t in its expected form', name);
    }
    const extra = Object.keys(index).filter((key) => !['format', 'version', 'kdf', 'nonce', 'data'].includes(key));
    const inKdf = Object.keys(index.kdf ?? {}).filter((key) => !['name', 'iterations', 'salt'].includes(key));
    if (extra.length + inKdf.length > 0) add(where, 'photo-data', 'the photo list holds something readable', [...extra, ...inKdf].join(', '));
    return;
  }
  if (!/^[0-9a-f]{32}\.bin$/.test(name) || bytes.subarray(0, 3).toString('latin1') !== 'GDP') add(where, 'photo-data', 'not a sealed photo', name);
}

function check(root, file, kind) {
  const where = `${kind === 'site' ? 'site: ' : ''}${file}`;
  const bytes = readFileSync(path.join(root, file));
  // The file's name is checked like its contents.
  checkText(`${where} (its name)`, file, { built: false, source: false });
  if (PRIVATE_NAME.test(file)) add(where, 'secret', 'a file of a kind that is never published', file.split('/').pop());
  if (bytes.length > LARGEST && !LARGE_ALLOWED.includes(file)) add(where, 'large-file', `over ${LARGEST / 1024} KB and not listed`, `${Math.round(bytes.length / 1024)} KB`);
  if (/^(?:public\/)?photos\//.test(file)) checkPack(where, file, bytes);
  if (PICTURE_FILE.test(file)) checkPicture(where, file, bytes, kind);
  const source = kind === 'repo' && /^(?:index\.html|public\/|src\/)/.test(file);
  if (BINARY.test(file)) checkText(where, wordsIn(bytes), { built: false, source: false });
  else checkText(where, bytes.toString('utf8'), { built: kind === 'site', source });
}

if (!existsSync(path.join(repo, 'package.json'))) {
  console.error(`sweep: there is no app at ${repo}`);
  process.exit(2);
}
if (site && !existsSync(path.join(site, 'index.html'))) {
  console.error(`sweep: there is no built site at ${site}. Run npm run build first, or pass --no-site.`);
  process.exit(2);
}

const tracked = repoFiles();
for (const file of tracked) check(repo, file, 'repo');
const built = site ? walk(site, site) : [];
for (const file of built) check(site, file, 'site');

const looked = `${tracked.length} files in the repo${site ? ` and ${built.length} in the built site` : ''}`;
if (findings.length === 0) {
  console.log(`sweep: clean. Looked at ${looked}.`);
} else {
  const unique = [...new Map(findings.map((f) => [`${f.where}|${f.rule}|${f.sample}`, f])).values()];
  for (const { where, rule, why, sample } of unique) console.error(`  [${rule}] ${where}: ${why} (${sample})`);
  console.error(`sweep: ${unique.length} finding${unique.length === 1 ? '' : 's'} in ${looked}.`);
  process.exit(1);
}
