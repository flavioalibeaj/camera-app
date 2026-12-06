/**
 * Serves the built Angular app, so one Node service can host the whole thing
 * (README → "Deploying"). Socket.IO still handles `/socket.io/`; every other
 * request ends up here.
 *
 * - A file that exists is sent as is.
 * - A path without a file extension (`/room/abc-defg-hij`, `/gallery`) is an
 *   app route: it gets `index.html` and the Angular router takes over.
 * - A missing file WITH an extension (`/old-chunk.js`) is a real 404. Sending
 *   index.html there would hand HTML to a <script> tag.
 *
 * Caching: Angular's hashed bundles (`main-TJY7KH43.js`) never change, so the
 * browser may keep them for a year. Everything else, above all `index.html`,
 * `ngsw-worker.js` and `ngsw.json`, must be checked on every load, or the
 * service worker would never notice a new deploy.
 */
import { createReadStream, statSync, type Stats } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
};

/** Angular's content-hashed output, e.g. `main-TJY7KH43.js`, `chunk-C3kQz4s-.js`. */
const HASHED_FILE = /^(?:main|chunk|polyfills|styles|worker)-[A-Za-z0-9_-]{8}\.(?:js|css)$/;

export type RequestHandler = (req: IncomingMessage, res: ServerResponse) => void;

/** `Cache-Control` for a file name (no folders). Exported for tests. */
export function cacheControlFor(fileName: string): string {
  return HASHED_FILE.test(fileName) ? 'public, max-age=31536000, immutable' : 'no-cache';
}

/**
 * Turns a request URL into a path inside `rootDir`, or `null` if it is
 * malformed or tries to leave the folder (`/../server/src/index.ts`).
 * Exported for tests.
 */
export function resolveInRoot(rootDir: string, url: string): string | null {
  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(url, 'http://localhost').pathname);
  } catch {
    return null; // e.g. `/%E0%A4%A`
  }
  if (pathname.includes('\0')) return null;

  const root = normalize(rootDir + sep);
  const filePath = normalize(join(root, pathname));
  return filePath.startsWith(root) ? filePath : null;
}

function fileStats(path: string): Stats | null {
  try {
    const stats = statSync(path);
    return stats.isFile() ? stats : null;
  } catch {
    return null;
  }
}

/** A request handler that serves `rootDir`, with `index.html` for app routes. */
export function createStaticHandler(rootDir: string): RequestHandler {
  const indexPath = join(rootDir, 'index.html');

  return (req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }

    const requested = resolveInRoot(rootDir, req.url ?? '/');
    if (requested === null) {
      res.writeHead(400).end();
      return;
    }

    let filePath = requested;
    let stats = fileStats(filePath);
    if (!stats && extname(filePath) === '') {
      filePath = indexPath; // an app route: let the Angular router handle it
      stats = fileStats(filePath);
    }
    if (!stats) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
      return;
    }

    const fileName = filePath.slice(filePath.lastIndexOf(sep) + 1);
    // Size + modified time is enough to tell versions apart, and costs no hashing.
    const etag = `W/"${stats.size.toString(16)}-${Math.floor(stats.mtimeMs).toString(16)}"`;
    const headers = {
      'Content-Type': CONTENT_TYPES[extname(fileName).toLowerCase()] ?? 'application/octet-stream',
      'Cache-Control': cacheControlFor(fileName),
      ETag: etag,
      'X-Content-Type-Options': 'nosniff',
    };

    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, headers).end();
      return;
    }

    res.writeHead(200, { ...headers, 'Content-Length': stats.size });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    createReadStream(filePath)
      .on('error', () => res.destroy())
      .pipe(res);
  };
}
