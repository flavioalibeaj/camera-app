/**
 * The "contract" between the browser and the signaling server.
 *
 * Every message that travels over Socket.IO is listed here, with its payload
 * type. Socket.IO's generics (`Server<ClientToServerEvents, ServerToClientEvents>`)
 * then make TypeScript reject typos such as `socket.emit('peer-join', …)`.
 *
 * The Angular client keeps a copy of these types (Milestone 3:
 * `src/app/core/models/signal-message.ts`). Keep the two in sync.
 */

// ── WebRTC payload shapes ────────────────────────────────────────────────────
// Node has no DOM, so `RTCSessionDescriptionInit` / `RTCIceCandidateInit` don't
// exist here. These minimal look-alikes are enough: the server never reads them.

/** An SDP offer or answer: "here is the media I want to send/receive". */
export interface SessionDescriptionLike {
  type: string; // 'offer' | 'answer' | 'pranswer' | 'rollback'
  sdp?: string;
}

/** One ICE candidate: "here is one network address you might reach me at". */
export interface IceCandidateLike {
  candidate?: string;
  sdpMid?: string | null;
  sdpMLineIndex?: number | null;
  usernameFragment?: string | null;
}

/** Relayed as-is to the other peer. Contains a description OR a candidate. */
export interface SignalPayload {
  description?: SessionDescriptionLike;
  candidate?: IceCandidateLike;
}

// ── Event payloads ───────────────────────────────────────────────────────────

export interface JoinPayload {
  roomId: string;
  name: string;
}

export interface JoinedPayload {
  roomId: string;
  /** true = you are the first one here, so you wait for the other person. */
  isInitiator: boolean;
  /** Name of the person already in the room (only when you are second). */
  peerName?: string;
}

export interface PeerJoinedPayload {
  name: string;
}

export interface RoomFullPayload {
  roomId: string;
}

// ── Typed Socket.IO event maps ───────────────────────────────────────────────

/** Messages the browser sends to the server. */
export interface ClientToServerEvents {
  join: (payload: JoinPayload) => void;
  signal: (payload: SignalPayload) => void;
  leave: () => void;
}

/** Messages the server sends to a browser. */
export interface ServerToClientEvents {
  joined: (payload: JoinedPayload) => void;
  'peer-joined': (payload: PeerJoinedPayload) => void;
  'room-full': (payload: RoomFullPayload) => void;
  signal: (payload: SignalPayload) => void;
  'peer-left': () => void;
}

/** Not used: we run a single server process. */
export type InterServerEvents = Record<string, never>;

/** Per-socket state that Socket.IO stores for us (`socket.data`). */
export interface SocketData {
  /** The room this socket is currently in, if any. */
  roomId?: string;
}

// ── Validation ───────────────────────────────────────────────────────────────
// Anything can arrive over a socket, not just what our Angular app sends.
// Invalid messages are silently ignored (never thrown), so a bad client
// cannot crash the server or pollute the room list.

export const ROOM_ID_PATTERN = /^[a-z0-9-]{3,32}$/;
export const MAX_NAME_LENGTH = 30;

export function isValidRoomId(value: unknown): value is string {
  return typeof value === 'string' && ROOM_ID_PATTERN.test(value);
}

export function isValidName(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  return trimmed.length >= 1 && trimmed.length <= MAX_NAME_LENGTH;
}

export function isValidJoin(value: unknown): value is JoinPayload {
  if (!isPlainObject(value)) return false;
  return isValidRoomId(value['roomId']) && isValidName(value['name']);
}

/**
 * Checks only the *envelope* of a signal message: an object that carries a
 * `description` or a `candidate`. We deliberately do NOT look inside the SDP
 * or the candidate: they belong to the two browsers, and the server is just a pipe.
 */
export function isSignalPayload(value: unknown): value is SignalPayload {
  if (!isPlainObject(value)) return false;
  return isPlainObject(value['description']) || isPlainObject(value['candidate']);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
