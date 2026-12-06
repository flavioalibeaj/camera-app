/// <reference types="vitest/globals" />
/**
 * The single-service deploy: one HTTP server serves the built web app AND
 * Socket.IO. Uses a temporary folder that looks like Angular's build output.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { io as connect } from 'socket.io-client';
import { createSignalingServer, type SignalingServer } from '../src/signaling.js';
import { cacheControlFor, createStaticHandler, resolveInRoot } from '../src/static.js';

const INDEX_HTML = '<!doctype html><title>app</title>';

let rootDir: string;
let httpServer: HttpServer;
let io: SignalingServer;
let url: string;

beforeEach(async () => {
  rootDir = mkdtempSync(join(tmpdir(), 'camera-app-static-'));
  writeFileSync(join(rootDir, 'index.html'), INDEX_HTML);
  writeFileSync(join(rootDir, 'main-TJY7KH43.js'), 'console.log(1);');
  writeFileSync(join(rootDir, 'ngsw.json'), '{}');
  mkdirSync(join(rootDir, 'icons'));
  writeFileSync(join(rootDir, 'icons', 'icon.svg'), '<svg/>');

  httpServer = createServer(createStaticHandler(rootDir));
  io = createSignalingServer(httpServer, { log: () => {} });
  await new Promise<void>((resolve) => httpServer.listen(0, resolve));
  url = `http://localhost:${(httpServer.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await io.close(); // also closes httpServer
  rmSync(rootDir, { recursive: true, force: true });
});

describe('static files', () => {
  it('serves index.html at /', async () => {
    const res = await fetch(`${url}/`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    expect(res.headers.get('cache-control')).toBe('no-cache');
    expect(await res.text()).toBe(INDEX_HTML);
  });

  it('serves index.html for app routes, so room links work', async () => {
    const res = await fetch(`${url}/room/abc-defg-hij`);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe(INDEX_HTML);
  });

  it('caches hashed bundles for a year, everything else never without checking', async () => {
    const bundle = await fetch(`${url}/main-TJY7KH43.js`);
    expect(bundle.headers.get('content-type')).toContain('text/javascript');
    expect(bundle.headers.get('cache-control')).toContain('immutable');

    const manifest = await fetch(`${url}/ngsw.json`);
    expect(manifest.headers.get('cache-control')).toBe('no-cache');
  });

  it('serves files in sub-folders', async () => {
    const res = await fetch(`${url}/icons/icon.svg`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/svg+xml');
  });

  it('answers 404 (not index.html) for a missing file with an extension', async () => {
    const res = await fetch(`${url}/chunk-GONE1234.js`);
    expect(res.status).toBe(404);
  });

  it('answers 304 when the ETag still matches', async () => {
    const first = await fetch(`${url}/`);
    const etag = first.headers.get('etag');
    expect(etag).toBeTruthy();
    const second = await fetch(`${url}/`, { headers: { 'If-None-Match': etag! } });
    expect(second.status).toBe(304);
  });

  it('refuses anything but GET and HEAD', async () => {
    const res = await fetch(`${url}/`, { method: 'POST' });
    expect(res.status).toBe(405);
  });

  it('keeps Socket.IO working on the same server', async () => {
    const client = connect(url, { forceNew: true, transports: ['polling', 'websocket'] });
    try {
      await new Promise<void>((resolve, reject) => {
        client.once('connect', resolve);
        client.once('connect_error', reject);
      });
      expect(client.connected).toBe(true);
    } finally {
      client.disconnect();
    }
  });
});

describe('resolveInRoot', () => {
  const root = join(tmpdir(), 'site');

  it('maps a URL to a file inside the folder', () => {
    expect(resolveInRoot(root, '/icons/a.png?v=2')).toBe(join(root, 'icons', 'a.png'));
  });

  it('never leaves the folder', () => {
    // The URL parser already folds an encoded `..` segment away…
    expect(resolveInRoot(root, '/%2e%2e/secret.txt')).toBe(join(root, 'secret.txt'));
    // …but an encoded slash only becomes a `/` after decoding: refused.
    expect(resolveInRoot(root, '/..%2f..%2fsecret.txt')).toBeNull();
  });

  it('refuses malformed URLs and null bytes', () => {
    expect(resolveInRoot(root, '/%E0%A4%A')).toBeNull();
    expect(resolveInRoot(root, '/index.html%00.js')).toBeNull();
  });
});

describe('cacheControlFor', () => {
  it('recognises Angular hashed output only', () => {
    expect(cacheControlFor('chunk-C3kQz4s-.js')).toContain('immutable');
    expect(cacheControlFor('styles-OI427S63.css')).toContain('immutable');
    expect(cacheControlFor('index.html')).toBe('no-cache');
    expect(cacheControlFor('ngsw-worker.js')).toBe('no-cache');
    expect(cacheControlFor('worker-basic.min.js')).toBe('no-cache');
  });
});
