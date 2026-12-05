/**
 * Signaling: the "matchmaker" that lets two browsers find each other.
 *
 * Flow for one call (see README → "How video chat works"):
 *
 *   A: join ─────────►  room [A]            A gets `joined { isInitiator: true }` and waits
 *   B: join ─────────►  room [A, B]         B gets `joined { isInitiator: false, peerName }`
 *                                           A gets `peer-joined { name }` → A makes the offer
 *   A: signal(offer) ─► relay ─► B          B answers…
 *   B: signal(answer) ► relay ─► A
 *   both: signal(ICE candidates) ⇄ relay    …until the browsers connect directly.
 *
 * After that, audio/video go browser ↔ browser. This file never sees media.
 */
import type { Server as HttpServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import {
  isSignalPayload,
  isValidJoin,
  type ClientToServerEvents,
  type InterServerEvents,
  type ServerToClientEvents,
  type SocketData,
} from './events.js';
import { MAX_ROOM_SIZE, RoomRegistry } from './rooms.js';

export type SignalingServer = Server<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>;
type SignalingSocket = Socket<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>;

export interface SignalingOptions {
  /** Where log lines go. Tests pass a no-op to keep output clean. */
  log?: (message: string) => void;
  /** Web app origins allowed to connect from another origin (see cors.ts). Empty = same-origin only. */
  corsOrigin?: string[];
}

export function createSignalingServer(httpServer: HttpServer, options: SignalingOptions = {}): SignalingServer {
  const log = options.log ?? ((message: string) => console.log(message));
  const rooms = new RoomRegistry();

  // No CORS by default: in development the Angular dev server proxies
  // /socket.io to us (proxy.conf.json), so the browser sees a same-origin
  // request. A deployed web app on another origin must be listed explicitly.
  const corsOrigin = options.corsOrigin ?? [];
  const io: SignalingServer = new Server(httpServer, corsOrigin.length > 0 ? { cors: { origin: corsOrigin } } : {});

  /** Shared by `leave` (hang up) and `disconnect` (tab closed, Wi-Fi lost…). */
  function leaveCurrentRoom(socket: SignalingSocket): void {
    const roomId = socket.data.roomId;
    if (!roomId) return;

    const remaining = rooms.leave(roomId, socket.id);
    socket.data.roomId = undefined;
    void socket.leave(roomId);

    // Tell whoever is still there. Their client closes its RTCPeerConnection
    // and goes back to "waiting"; the same link works when someone rejoins.
    socket.to(roomId).emit('peer-left');
    log(`🚶 leave ${roomId} (${remaining.length}/${MAX_ROOM_SIZE})`);
  }

  io.on('connection', (socket) => {
    // ── join ────────────────────────────────────────────────────────────────
    socket.on('join', (payload) => {
      // 1. Never trust the network: ignore anything malformed.
      if (!isValidJoin(payload)) return;
      const roomId = payload.roomId;
      const name = payload.name.trim();
      const rejoin = socket.data.roomId === roomId;

      // 2. Room full? Tell only this socket. It stays in whatever room it was in.
      if (!rejoin && rooms.isFull(roomId)) {
        socket.emit('room-full', { roomId });
        log(`🚫 full  ${roomId}`);
        return;
      }

      // 3. One room per socket: switching rooms means leaving the old one first.
      if (!rejoin) leaveCurrentRoom(socket);

      const result = rooms.join(roomId, socket.id, name);
      if (!result.ok) {
        socket.emit('room-full', { roomId });
        return;
      }

      // 4. Join the Socket.IO room too: it lets us write `socket.to(roomId)`
      //    to reach "everyone in this room except me".
      void socket.join(roomId);
      socket.data.roomId = roomId;

      // 5. Tell the newcomer whether they are first (wait) or second (expect an offer).
      const peer = result.peers[0];
      socket.emit('joined', {
        roomId,
        isInitiator: result.isInitiator,
        ...(peer ? { peerName: peer.name } : {}),
      });

      // 6. Tell the person already waiting: it's their cue to create the offer.
      if (peer && !rejoin) socket.to(roomId).emit('peer-joined', { name });

      log(`🚪 join  ${roomId} (${result.peers.length + 1}/${MAX_ROOM_SIZE})`);
    });

    // ── signal ──────────────────────────────────────────────────────────────
    // The heart of signaling, and it's tiny: forward the message, untouched,
    // to the other person in the room. We never read the SDP or ICE inside.
    socket.on('signal', (payload) => {
      const roomId = socket.data.roomId;
      if (!roomId || !isSignalPayload(payload)) return;
      socket.to(roomId).emit('signal', payload);
    });

    // ── leave / disconnect ──────────────────────────────────────────────────
    socket.on('leave', () => leaveCurrentRoom(socket));
    // A closed tab or lost network never sends `leave`, so we must also clean
    // up here. Socket.IO notices via missed heartbeats (ping/pong).
    socket.on('disconnect', () => leaveCurrentRoom(socket));
  });

  return io;
}
