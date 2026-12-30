// A small server for the built site that a test can switch off or change, to try the app with the
// connection gone or with a new version published. WebKit's own "offline" switch in the test driver
// also cuts off the service worker, so it can't be used.
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';

const TYPES: Record<string, string> = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp',
  '.webmanifest': 'application/manifest+json',
};

export interface Site {
  url: string;
  /** Change a file as it is served, as if a new version had been published. */
  change(file: string, edit: (content: string) => string): void;
  stop(): Promise<void>;
}

export async function serveSite(): Promise<Site> {
  const folder = path.resolve(`test-output/${process.env.GD_PORT ?? '4310'}/site`);
  const edits = new Map<string, (content: string) => string>();
  const server = createServer((request, response) => {
    void (async () => {
      const { pathname } = new URL(request.url!, 'http://localhost');
      const file = pathname.replace(/^\/games-drawer\//, '') || 'index.html';
      try {
        const full = path.join(folder, file);
        if (!pathname.startsWith('/games-drawer/') || !full.startsWith(folder)) throw new Error('outside');
        const content = await readFile(full);
        response.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'max-age=600' });
        const edit = edits.get(file);
        response.end(edit ? edit(content.toString('utf8')) : content);
      } catch {
        response.writeHead(404).end('Not found');
      }
    })();
  });
  await new Promise<void>((resolve) => server.listen(0, 'localhost', resolve));
  return {
    url: `http://localhost:${(server.address() as AddressInfo).port}/games-drawer/`,
    change: (file, edit) => edits.set(file, edit),
    stop: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
