// Marks the generated folders so that Dropbox leaves them alone. Runs after every npm install.
// Only does anything on Windows; safe to run at any time.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function keepOutOfSync() {
  if (process.platform !== 'win32') return;
  for (const name of ['node_modules', 'dist', 'test-output']) {
    const folder = path.join(root, name);
    try {
      mkdirSync(folder, { recursive: true });
      writeFileSync(`${folder}:com.dropbox.ignored`, '1');
    } catch {
      console.warn(`Could not mark ${name} as ignored by Dropbox.`);
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) keepOutOfSync();
