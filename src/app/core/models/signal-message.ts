/**
 * Client copy of the signaling contract (`server/src/events.ts`).
 * ⚠️ Keep the two files in sync: same event names, same payloads.
 *
 * The browser has the real WebRTC types, so here `SignalPayload` uses
 * `RTCSessionDescriptionInit` / `RTCIceCandidateInit` instead of the
 * server's look-alikes.
 */

/** Relayed untouched by the server to the other person. One of the two is set. */
export interface SignalPayload {
  /** An SDP offer or answer: "this is the media I will send / can receive". */
  description?: RTCSessionDescriptionInit;
  /** One ICE candidate: "this is one network address you might reach me at". */
  candidate?: RTCIceCandidateInit;
}

export interface JoinPayload {
  roomId: string;
  name: string;
}

export interface JoinedPayload {
  roomId: string;
  /** true = you are first: wait for someone to arrive. */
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

/** Browser → server. */
export interface ClientToServerEvents {
  join: (payload: JoinPayload) => void;
  signal: (payload: SignalPayload) => void;
  leave: () => void;
}

/** Server → browser. */
export interface ServerToClientEvents {
  joined: (payload: JoinedPayload) => void;
  'peer-joined': (payload: PeerJoinedPayload) => void;
  'room-full': (payload: RoomFullPayload) => void;
  signal: (payload: SignalPayload) => void;
  'peer-left': () => void;
}
