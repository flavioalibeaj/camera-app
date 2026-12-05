/**
 * Entry point: start the signaling server.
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
import { createServer } from 'node:http';
import { parseCorsOrigins } from './cors.js';
import { createSignalingServer } from './signaling.js';

const PORT = Number(process.env['PORT'] ?? 3001);
// Only for a deploy where the web app is on another origin (see cors.ts).
const CORS_ORIGIN = parseCorsOrigins(process.env['CORS_ORIGIN']);

// A plain Node HTTP server. Socket.IO attaches to it and handles the
// `/socket.io/` path (HTTP long-polling first, then upgrades to WebSocket).
const httpServer = createServer();
createSignalingServer(httpServer, { corsOrigin: CORS_ORIGIN });

httpServer.listen(PORT, () => {
  console.log(`🚦 Signaling server listening on :${PORT}`);
});
