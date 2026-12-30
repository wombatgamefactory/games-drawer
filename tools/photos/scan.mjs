// Looks through what is about to be published for anything that should not be there. It is a second
// line of defence: the first is that everything private is inside AES-GCM. Findings name the kind of
// thing and the file, never the thing itself.

const MARKERS = ['Exif\0\0', 'ICC_PROFILE', 'http://ns.adobe.com/', 'Photoshop 3.0', '<x:xmpmeta', 'GPSLatitude'];
/** Shorter than this would turn up in random bytes by chance. */
const SHORTEST = 6;
const INDEX_NAME = 'index.json';
const PHOTO_NAME = /^[0-9a-f]{32}\.bin$/;

const lower = (buffer) => Buffer.from(buffer).toString('latin1').toLowerCase();

/** The ways a piece of text might be written into a file. */
function spellings(text) {
  const escaped = JSON.stringify(text).slice(1, -1);
  const ascii = escaped.replace(/[\u0080-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
  const forms = [Buffer.from(text, 'utf8'), Buffer.from(text.normalize('NFD'), 'utf8'), Buffer.from(text, 'utf16le'), Buffer.from(text, 'utf16le').swap16(), Buffer.from(ascii, 'latin1')];
  return [...new Set(forms.map(lower))];
}

/** Dates as a camera writes them, and as people and programs often rewrite them. */
function dateForms(value) {
  const m = /^(\d{4})[:\-](\d\d)[:\-](\d\d)/.exec(value);
  if (!m) return [value];
  const [, y, mo, d] = m;
  return [value, `${y}:${mo}:${d}`, `${y}-${mo}-${d}`, `${y}/${mo}/${d}`, `${d}/${mo}/${y}`, `${y}${mo}${d}`];
}

/**
 * The things that must not appear: { code, key (bytes), names, captions, words (dates, camera names) }.
 * Returns [{ kind, needle }] with each needle lower-cased bytes held as latin1.
 */
export function needlesFor({ code, key, names = [], captions = [], words = [] }) {
  const needles = [];
  const add = (kind, texts) => {
    for (const text of texts) {
      if (!text || text.length < SHORTEST) continue;
      for (const needle of spellings(text)) needles.push({ kind, needle });
    }
  };
  if (code) add('family code', [code, code.match(/.{4}/g).join('-'), code.match(/.{4}/g).join(' ')]);
  if (key) {
    const bytes = Buffer.from(key);
    needles.push({ kind: 'key', needle: lower(bytes) });
    add('key', [bytes.toString('hex'), bytes.toString('base64').replace(/=+$/, ''), bytes.toString('base64url')]);
  }
  for (const name of names) add('original name', [name, name.replace(/\.[^.]*$/, '')]);
  add('caption', captions);
  add('date or camera detail', words.flatMap(dateForms));
  add('metadata', MARKERS);
  return needles;
}

/** `files` is [{ name, bytes }]: everything that will be in the published folder. */
export function scanPublished(files, needles) {
  const findings = [];
  for (const { name, bytes } of files) {
    if (name !== INDEX_NAME && !PHOTO_NAME.test(name)) findings.push({ file: '(another file)', kind: 'unexpected file' });
    const content = lower(bytes);
    const fileName = lower(Buffer.from(name, 'utf8'));
    for (const { kind, needle } of needles) {
      if (content.includes(needle) || fileName.includes(needle)) findings.push({ file: PHOTO_NAME.test(name) || name === INDEX_NAME ? name : '(another file)', kind });
    }
    if (name === INDEX_NAME) findings.push(...unexpectedFields(bytes));
  }
  return [...new Map(findings.map((f) => [`${f.file}|${f.kind}`, f])).values()];
}

/** The index may hold these fields and no others. */
function unexpectedFields(bytes) {
  const allowed = { format: 1, version: 1, kdf: { name: 1, iterations: 1, salt: 1 }, nonce: 1, data: 1 };
  const bad = [{ file: INDEX_NAME, kind: 'unexpected field' }];
  try {
    const value = JSON.parse(Buffer.from(bytes).toString('utf8'));
    const extra = Object.keys(value).some((k) => !(k in allowed)) || Object.keys(value.kdf ?? {}).some((k) => !(k in allowed.kdf));
    return extra ? bad : [];
  } catch {
    return bad;
  }
}
