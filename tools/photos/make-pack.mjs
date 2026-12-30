// Encrypts the family photos for publishing. From the app's folder:
//
//   node tools/photos/make-pack.mjs [photo folder] [--remove] [--new-code]
//
// The photo folder is ../family-photos unless given. It must be outside this repository.
//   --remove    take down published photos that are no longer in the folder
//   --new-code  make a new family code (it was lost or leaked); everyone types the new one once
//
// Needs Node 24 and Python with Pillow (and pillow-heif for HEIC photos).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makePack, PackError } from './pack.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const flags = args.filter((a) => a.startsWith('--'));
const folders = args.filter((a) => !a.startsWith('--'));

if (flags.some((f) => !['--remove', '--new-code'].includes(f)) || folders.length > 1) {
  console.log('Usage: node tools/photos/make-pack.mjs [photo folder] [--remove] [--new-code]');
  process.exit(flags.includes('--help') ? 0 : 1);
}

const input = path.resolve(folders[0] ?? path.join(repo, '..', 'family-photos'));

try {
  const result = await makePack({
    input,
    out: path.join(repo, 'public', 'photos'),
    repo,
    remove: flags.includes('--remove'),
    newCode: flags.includes('--new-code'),
    log: (line) => console.log(line),
  });
  const list = (title, names) => {
    if (names.length) console.log(`\n${title}:\n${names.map((n) => `  - ${n}`).join('\n')}`);
  };
  list('Added', result.added);
  list('Changed (kept its place)', result.updated);
  list('Put back', result.restored);
  list('Taken down', result.removed);
  list('Left out', result.skipped.map((s) => `${s.name}: ${s.reason}`));
  list('Please check', result.warnings);
  if (result.total === undefined) console.log(`\nThere are no photos to publish. Put some in ${input} and run this again.`);
  else if (!result.changed) console.log(`\nNothing to publish: the ${result.total} published photos are up to date.`);
  else console.log(`\nDone: ${result.total} photos are ready to publish in public/photos.`);
  if (result.preview) console.log(`\nLook at this before publishing:\n  ${result.preview}`);
  if (result.codeFile && result.total !== undefined) console.log(`\nThe family code is in:\n  ${result.codeFile}`);
  if (result.rekeyed) console.log('\nThe code has changed. Give the new one to your family: the old one opens nothing published from now on.\nCopies published before can still be opened with the old code by anyone who saved them.');
} catch (error) {
  console.error(`\n${error instanceof PackError ? error.message : (error?.stack ?? error)}`);
  process.exitCode = 1;
}
