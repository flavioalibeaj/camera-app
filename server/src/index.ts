/**
 * Entry point: start the signaling server (and, when it has been built, the
 * web app too).
 *
 * WHY THIS EXISTS: two browsers cannot find each other on their own. Before a
 * peer-to-peer WebRTC connection exists, they need a "go-between" to swap a few
 * small JSON messages: the SDP offer, the SDP answer and ICE candidates.
 * That go-between is this server.
 *
 * IMPORTANT: audio and video NEVER flow through here. Once the browsers have
 * exchanged those messages, media goes directly browser ↔ browser (or via a
 * TURN relay). This server only ever sees a few kilobytes of text per call.
 *
 * The actual logic lives in signaling.ts (sockets) and rooms.ts (rules), so
 * tests can start their own server on a random port without running this file.
 */
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { parseCorsOrigins } from './cors.js';
import { createSignalingServer } from './signaling.js';
import { createStaticHandler, type RequestHandler } from './static.js';

const PORT = Number(process.env['PORT'] ?? 3001);
// Only for a deploy where the web app is on another origin (see cors.ts).
const CORS_ORIGIN = parseCorsOrigins(process.env['CORS_ORIGIN']);
// The Angular build (`npm run build` at the repo root). From server/dist/ or
// server/src/, two folders up is the repo root. STATIC_DIR overrides it.
const STATIC_DIR =
  process.env['STATIC_DIR'] ?? fileURLToPath(new URL('../../dist/camera-app/browser/', import.meta.url));

// Single-service deploy: if the web app has been built, serve it too, so the
// page and /socket.io share one origin (no CORS, no `signalingUrl`).
// In development `ng serve` serves the app instead, and this stays off.
const serveApp = process.env['SERVE_STATIC'] !== 'false' && existsSync(STATIC_DIR);
const serveStatic = serveApp ? createStaticHandler(STATIC_DIR) : null;

const handleRequest: RequestHandler = (req, res) => {
  // For the host's health check (render.yaml → healthCheckPath).
  if (req.url === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }).end('ok');
    return;
  }
  if (serveStatic) {
    serveStatic(req, res);
    return;
  }
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
};

// A plain Node HTTP server. Socket.IO attaches to it and takes over the
// `/socket.io/` path (HTTP long-polling first, then upgrades to WebSocket);
// every other request reaches `handleRequest`.
const httpServer = createServer(handleRequest);
createSignalingServer(httpServer, { corsOrigin: CORS_ORIGIN });

httpServer.listen(PORT, () => {
  console.log(`🚦 Signaling server listening on :${PORT}`);
  if (serveApp) console.log(`🌐 Serving the web app from ${STATIC_DIR}`);
});
