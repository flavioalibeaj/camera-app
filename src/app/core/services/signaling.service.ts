import { inject, Injectable, InjectionToken } from '@angular/core';
import { Observable, Subject } from 'rxjs';
import { io, type Socket } from 'socket.io-client';
import { environment } from '../../../environments/environment';
import type {
  ClientToServerEvents,
  JoinedPayload,
  PeerJoinedPayload,
  RoomFullPayload,
  ServerToClientEvents,
  SignalPayload,
} from '../models/signal-message';
import { rtcLog } from '../utils/rtc-log';

export type SignalingSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

/**
 * Creates the Socket.IO connection. A token (instead of calling `io()` inline)
 * lets tests hand in a fake socket without any network.
 *
 * `io()` with no URL = same origin as the page. In development the Angular dev
 * server proxies `/socket.io` to the signaling server (proxy.conf.json).
 * A deployed server elsewhere is set with `environment.signalingUrl`.
 */
export const SOCKET_FACTORY = new InjectionToken<() => SignalingSocket>('SOCKET_FACTORY', {
  providedIn: 'root',
  factory: () => () => connectSignaling(environment.signalingUrl),
});

/**
 * Opens the Socket.IO connection: to `url`, or to the page's own origin.
 * (`connect` is a parameter so tests can check the arguments without a network.)
 */
export function connectSignaling(url: string | undefined, connect: typeof io = io): SignalingSocket {
  const options = { reconnection: true, autoConnect: true };
  return url ? connect(url, options) : connect(options);
}

/**
 * Talks to the signaling server. It only carries small JSON messages
 * (join, offer/answer, ICE candidates…), never audio or video.
 */
@Injectable({ providedIn: 'root' })
export class SignalingService {
  private readonly createSocket = inject(SOCKET_FACTORY);
  private socket: SignalingSocket | null = null;
  /** The room we want to be in. Used to re-join after a reconnect. */
  private room: { roomId: string; name: string } | null = null;

  private readonly joinedSubject = new Subject<JoinedPayload>();
  private readonly peerJoinedSubject = new Subject<PeerJoinedPayload>();
  private readonly roomFullSubject = new Subject<RoomFullPayload>();
  private readonly signalSubject = new Subject<SignalPayload>();
  private readonly peerLeftSubject = new Subject<void>();

  readonly joined$: Observable<JoinedPayload> = this.joinedSubject.asObservable();
  readonly peerJoined$: Observable<PeerJoinedPayload> = this.peerJoinedSubject.asObservable();
  readonly roomFull$: Observable<RoomFullPayload> = this.roomFullSubject.asObservable();
  readonly signal$: Observable<SignalPayload> = this.signalSubject.asObservable();
  readonly peerLeft$: Observable<void> = this.peerLeftSubject.asObservable();

  /** Opens the connection (once). Safe to call repeatedly. */
  connect(): void {
    if (this.socket) return;
    const socket = this.createSocket();
    this.socket = socket;

    // `connect` fires on the first connection AND after every automatic
    // reconnection. After a reconnect the server sees a brand-new socket that
    // is in no room, so we (re)send `join`. The other person then gets
    // `peer-left` + `peer-joined`, and a fresh RTCPeerConnection is built.
    socket.on('connect', () => {
      if (!this.room) return;
      rtcLog('🔁', `[signal] connected, joining room ${this.room.roomId}`);
      socket.emit('join', this.room);
    });
    socket.on('disconnect', (reason) => rtcLog('🔌', `[signal] disconnected (${reason})`));

    socket.on('joined', (p) => {
      rtcLog('🚪', `[signal] joined room ${p.roomId} as ${p.isInitiator ? 'first (wait)' : `second (with ${p.peerName})`}`);
      this.joinedSubject.next(p);
    });
    socket.on('peer-joined', (p) => {
      rtcLog('👋', `[signal] ${p.name} joined: my turn to make the offer`);
      this.peerJoinedSubject.next(p);
    });
    socket.on('room-full', (p) => {
      rtcLog('🚫', `[signal] room ${p.roomId} is full`);
      this.roomFullSubject.next(p);
    });
    socket.on('signal', (p) => this.signalSubject.next(p));
    socket.on('peer-left', () => {
      rtcLog('👋', '[signal] the other person left');
      this.peerLeftSubject.next();
    });
  }

  join(roomId: string, name: string): void {
    this.connect();
    this.room = { roomId, name };
    // Not connected yet? The `connect` handler above sends the join, so it is
    // never sent twice (Socket.IO would otherwise buffer it AND we'd re-send).
    if (this.socket?.connected) this.socket.emit('join', this.room);
  }

  /** Sends an offer, answer or ICE candidate to the other person (via the server). */
  sendSignal(msg: SignalPayload): void {
    this.socket?.emit('signal', msg);
  }

  /** Hang up: leave the room but keep the connection. */
  leave(): void {
    if (!this.room) return;
    this.room = null;
    if (this.socket?.connected) this.socket.emit('leave');
  }

  /** Closes the connection completely. */
  disconnect(): void {
    this.room = null;
    this.socket?.disconnect();
    this.socket = null;
  }
}
