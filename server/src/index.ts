/**
 * Signaling server (placeholder for Milestone 0).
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
 * Milestone 1 adds rooms (max 2 people) and the `join` / `signal` / `leave` events.
 */
import { createServer } from 'node:http';
import { Server } from 'socket.io';

const PORT = Number(process.env.PORT ?? 3001);

// 1. A plain Node HTTP server. Socket.IO attaches to it and handles the
//    `/socket.io/` path (HTTP long-polling first, then upgrades to WebSocket).
const httpServer = createServer();

// 2. No CORS config is needed: in development the Angular dev server proxies
//    `/socket.io` to us (see proxy.conf.json), so the browser thinks it is
//    talking to its own origin (localhost:4200).
const io = new Server(httpServer);

io.on('connection', (socket) => {
  // Log the socket id only: never log user names or message contents.
  console.log(`🔌 client connected    ${socket.id}`);
  socket.on('disconnect', (reason) => {
    console.log(`👋 client disconnected ${socket.id} (${reason})`);
  });
});

httpServer.listen(PORT, () => {
  console.log(`🚦 Signaling server listening on :${PORT}`);
});
