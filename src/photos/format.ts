// The published form of the family photos, format version 1. Shared with the tool in tools/photos, which
// Node runs straight from this file, so it must import nothing. All cryptography is the browser's own
// Web Crypto: PBKDF2-SHA-256 to turn the family code into a key, AES-256-GCM for every file.
//
//   photos/index.json   { format, version, kdf: { name, iterations, salt }, nonce, data }
//                       `data` decrypts to the list of photos, padded with spaces.
//                       Before any photos are published it holds only `format` and `version`.
//   photos/<random>.bin "GDP" 1 | 12-byte nonce | ciphertext and tag
//                       The plaintext is a 4-byte length, the JPEG, then zeros up to a round size.
//
// Each encryption takes a new random nonce. Each file is bound to what it is (additional authenticated
// data): the list to its key settings, each photo to its id and its file name, so none can be swapped.

export const FORMAT = 'games-drawer-photos';
export const VERSION = 1;
export const INDEX_FILE = 'index.json';
export const PHOTO_FILE = /^[0-9a-f]{32}\.bin$/;
export const PHOTO_ID = /^f-[0-9a-f]{16}$/;
export const KDF_NAME = 'PBKDF2-SHA-256';
/** What the tool uses. About half a second in WebKit. */
export const ITERATIONS = 1_000_000;
/** The app refuses anything outside this, so a damaged list can't stall the iPad. */
const FEWEST_ITERATIONS = 600_000;
const MOST_ITERATIONS = 5_000_000;
const INDEX_BLOCK = 16 * 1024;
const PHOTO_BLOCK = 32 * 1024;
const MAGIC = [0x47, 0x44, 0x50, VERSION];
const NONCE_BYTES = 12;

type Bytes = Uint8Array<ArrayBuffer>;

export interface IndexFile {
  format: string;
  version: number;
  kdf: { name: string; iterations: number; salt: string };
  nonce: string;
  data: string;
}

export interface Subject {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PackPhoto {
  /** Stays with a photo for life: the app's progress is kept against it. */
  id: string;
  file: string;
  width: number;
  height: number;
  subject?: Subject;
  caption?: string;
  /** SHA-256 of the original, for the tool. Inside the encrypted list only. */
  source?: string;
}

/** A photo that was taken down. Its id is remembered so that nothing built on it breaks. */
export interface RetiredPhoto {
  id: string;
  width: number;
  height: number;
  source?: string;
}

export interface Pack {
  photos: PackPhoto[];
  retired: RetiredPhoto[];
}

export type Published = { kind: 'empty' } | { kind: 'pack'; index: IndexFile };

export function toBase64(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

export function fromBase64(text: string): Bytes {
  const raw = atob(text);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

const utf8 = (text: string): Bytes => new TextEncoder().encode(text) as Bytes;
const indexBinding = (kdf: IndexFile['kdf']): Bytes => utf8(`${FORMAT}|${VERSION}|index|${kdf.name}|${kdf.iterations}|${kdf.salt}`);
const photoBinding = (id: string, file: string): Bytes => utf8(`${FORMAT}|${VERSION}|photo|${id}|${file}`);

export const emptyIndexText = (): string => `${JSON.stringify({ format: FORMAT, version: VERSION })}\n`;

/** Null for anything damaged, cut short or from a format this app doesn't know. */
export function readIndex(text: string): Published | null {
  let value: Partial<IndexFile> | null;
  try {
    value = JSON.parse(text) as Partial<IndexFile> | null;
  } catch {
    return null;
  }
  if (!value || value.format !== FORMAT || value.version !== VERSION) return null;
  if (value.data === undefined && value.kdf === undefined) return { kind: 'empty' };
  const { kdf, nonce, data } = value;
  if (!kdf || kdf.name !== KDF_NAME || typeof kdf.salt !== 'string' || typeof nonce !== 'string' || typeof data !== 'string') return null;
  if (!Number.isInteger(kdf.iterations) || kdf.iterations < FEWEST_ITERATIONS || kdf.iterations > MOST_ITERATIONS) return null;
  return { kind: 'pack', index: value as IndexFile };
}

/** The key for a family code (20 letters, no hyphens). It can't be read out again (`extractable` false). */
export async function deriveKey(code: string, salt: string, iterations: number, usages: KeyUsage[]): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', utf8(code), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: fromBase64(salt), iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    usages,
  );
}

async function encrypt(key: CryptoKey, plain: Bytes, binding: Bytes): Promise<{ nonce: Bytes; data: Bytes }> {
  const nonce = crypto.getRandomValues(new Uint8Array(NONCE_BYTES));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, additionalData: binding }, key, plain);
  return { nonce, data: new Uint8Array(data) };
}

/** Throws if the key is wrong or a single bit has changed. */
async function decrypt(key: CryptoKey, nonce: Bytes, data: Bytes, binding: Bytes): Promise<Bytes> {
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce, additionalData: binding }, key, data));
}

export async function sealIndex(key: CryptoKey, salt: string, iterations: number, pack: Pack): Promise<string> {
  const json = utf8(JSON.stringify(pack));
  const plain = new Uint8Array(Math.ceil((json.length + 1) / INDEX_BLOCK) * INDEX_BLOCK).fill(0x20);
  plain.set(json);
  const kdf = { name: KDF_NAME, iterations, salt };
  const { nonce, data } = await encrypt(key, plain, indexBinding(kdf));
  const index: IndexFile = { format: FORMAT, version: VERSION, kdf, nonce: toBase64(nonce), data: toBase64(data) };
  return `${JSON.stringify(index)}\n`;
}

const isSize = (n: unknown): boolean => Number.isInteger(n) && (n as number) > 0 && (n as number) <= 20_000;

/** Throws if it can't be opened or doesn't hold what a list should. */
export async function openIndex(key: CryptoKey, index: IndexFile): Promise<Pack> {
  const plain = await decrypt(key, fromBase64(index.nonce), fromBase64(index.data), indexBinding(index.kdf));
  const pack = JSON.parse(new TextDecoder().decode(plain)) as Pack;
  const sound =
    Array.isArray(pack.photos) &&
    Array.isArray(pack.retired) &&
    pack.photos.every((p) => PHOTO_ID.test(p.id) && PHOTO_FILE.test(p.file) && isSize(p.width) && isSize(p.height)) &&
    pack.retired.every((p) => PHOTO_ID.test(p.id) && isSize(p.width) && isSize(p.height));
  if (!sound) throw new Error('The list of photos is not in the expected form.');
  return pack;
}

export async function sealPhoto(key: CryptoKey, id: string, file: string, image: Uint8Array): Promise<Bytes> {
  const plain = new Uint8Array(Math.ceil((image.length + 4) / PHOTO_BLOCK) * PHOTO_BLOCK);
  new DataView(plain.buffer).setUint32(0, image.length);
  plain.set(image, 4);
  const { nonce, data } = await encrypt(key, plain, photoBinding(id, file));
  const sealed = new Uint8Array(MAGIC.length + nonce.length + data.length);
  sealed.set(MAGIC);
  sealed.set(nonce, MAGIC.length);
  sealed.set(data, MAGIC.length + nonce.length);
  return sealed;
}

export const nonceOf = (sealed: Uint8Array): Uint8Array => sealed.subarray(MAGIC.length, MAGIC.length + NONCE_BYTES);

/** The image. Throws if the file is damaged, changed, cut short, or belongs to another photo or name. */
export async function openPhoto(key: CryptoKey, sealed: ArrayBuffer | Uint8Array, id: string, file: string): Promise<Bytes> {
  const bytes = new Uint8Array(sealed);
  if (bytes.length < MAGIC.length + NONCE_BYTES + 16 || MAGIC.some((b, i) => bytes[i] !== b)) {
    throw new Error('Not a photo file.');
  }
  const start = MAGIC.length + NONCE_BYTES;
  const plain = await decrypt(key, bytes.slice(MAGIC.length, start), bytes.slice(start), photoBinding(id, file));
  const length = new DataView(plain.buffer).getUint32(0);
  if (length > plain.length - 4) throw new Error('Not a photo file.');
  return plain.slice(4, 4 + length);
}
