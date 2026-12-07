import { effect, inject, Injectable, signal, untracked } from '@angular/core';
import { Observable, Subject, Subscription } from 'rxjs';
import type { JoinedPayload, PeerJoinedPayload, SignalPayload } from '../models/signal-message';
import { rtcLog } from '../utils/rtc-log';
import { ChatService } from './chat.service';
import { RemoteStateService } from './remote-state.service';
import { MediaService } from './media.service';
import { PeerConnectionService } from './peer-connection.service';
import { SignalingService } from './signaling.service';

export type CallState =
  | 'idle' // nothing happening
  | 'getting-media' // waiting for camera/mic permission
  | 'waiting' // in the room, alone
  | 'connecting' // the other person is here; offer/answer/ICE in progress
  | 'in-call' // media is flowing peer-to-peer
  | 'reconnecting' // the connection dropped; ICE is trying to recover
  | 'room-full' // two people are already in this room
  | 'peer-left' // the other person just left (briefly, then back to 'waiting')
  | 'ended' // you hung up
  | 'error'; // camera/mic could not be started

/** One-off events for snackbars ("Bob joined", "Bob left"). */
export interface CallNotice {
  kind: 'peer-joined' | 'peer-left';
  name: string;
}

/** How long "Other person left" is shown before going back to "waiting". */
export const PEER_LEFT_DELAY_MS = 3000;

/**
 * The conductor: wires camera (MediaService), matchmaking (SignalingService)
 * and the peer link (PeerConnectionService) together, and exposes one simple
 * `state` for the UI.
 *
 *   start() → getting-media → join → waiting ──peer-joined──► connecting ─► in-call
 *                                     ▲                                      │
 *                                     └───────── peer-left (3 s) ◄───────────┘
 */
@Injectable({ providedIn: 'root' })
export class CallService {
  private readonly media = inject(MediaService);
  private readonly signaling = inject(SignalingService);
  private readonly peer = inject(PeerConnectionService);
  private readonly chat = inject(ChatService);
  // Injected here so it runs for the whole call: it sends our mic/camera state
  // the moment the data channel opens.
  private readonly remoteState = inject(RemoteStateService);

  readonly state = signal<CallState>('idle');
  readonly roomId = signal<string | null>(null);
  readonly peerName = signal<string | null>(null);

  private readonly noticesSubject = new Subject<CallNotice>();
  readonly notices$: Observable<CallNotice> = this.noticesSubject.asObservable();

  private subscriptions: Subscription | null = null;
  private peerLeftTimer: ReturnType<typeof setTimeout> | null = null;
  /** Bumped by every start/hangUp so a slow camera prompt can't revive an ended call. */
  private generation = 0;
  /** Closing the tab never sends `leave`: tell the server ourselves when we can. */
  private readonly onPageHide = () => this.signaling.leave();

  constructor() {
    // Follow the peer connection: it, not signaling, tells us when media flows.
    effect(() => {
      const connection = this.peer.connectionState();
      untracked(() => this.onConnectionState(connection));
    });
  }

  /** Get media → join the room → wait or connect. */
  async start(roomId: string, name: string): Promise<void> {
    this.teardown();
    const generation = ++this.generation;
    this.roomId.set(roomId);
    this.peerName.set(null);
    this.state.set('getting-media');

    if (!this.media.localStream()) {
      const ok = await this.media.start();
      if (generation !== this.generation) return; // hung up while the prompt was open
      if (!ok) {
        this.state.set('error');
        return;
      }
    }

    this.signaling.connect();
    this.subscriptions = new Subscription();
    this.subscriptions.add(this.signaling.joined$.subscribe((p) => this.onJoined(p)));
    this.subscriptions.add(this.signaling.peerJoined$.subscribe((p) => this.onPeerJoined(p)));
    this.subscriptions.add(this.signaling.signal$.subscribe((m) => this.onSignal(m)));
    this.subscriptions.add(this.signaling.peerLeft$.subscribe(() => this.onPeerLeft()));
    this.subscriptions.add(this.signaling.roomFull$.subscribe(() => this.onRoomFull()));

    window.addEventListener('pagehide', this.onPageHide);
    window.addEventListener('beforeunload', this.onPageHide);

    this.signaling.join(roomId, name);
  }

  /** Leave the room, close the connection, release camera + mic. */
  hangUp(): void {
    rtcLog('📴', '[call] hanging up');
    this.generation++;
    this.signaling.leave();
    this.teardown();
    this.media.stopAll();
    this.chat.reset(); // peer-to-peer only: the conversation ends with the call
    this.remoteState.reset();
    this.signaling.disconnect();
    this.peerName.set(null);
    this.state.set('ended');
  }

  private onJoined(p: JoinedPayload): void {
    this.peerName.set(p.peerName ?? null);
    if (p.isInitiator) {
      // Alone in the room: nothing to do until someone arrives.
      this.peer.close();
      this.state.set('waiting');
    } else {
      // Someone is already here and will send us an offer: get ready to answer.
      this.createPeer();
      this.state.set('connecting');
      if (p.peerName) this.noticesSubject.next({ kind: 'peer-joined', name: p.peerName });
    }
  }

  private onPeerJoined(p: PeerJoinedPayload): void {
    this.clearPeerLeftTimer();
    this.peerName.set(p.name);
    // A fresh RTCPeerConnection for every new person (never reuse a closed one).
    this.createPeer();
    this.state.set('connecting');
    this.noticesSubject.next({ kind: 'peer-joined', name: p.name });
    void this.peer.makeOffer();
  }

  private onSignal(msg: SignalPayload): void {
    // Normally the pc already exists (created on `joined`); this is a safety net.
    if (!this.peer.hasConnection) this.createPeer();
    void this.peer.handleSignal(msg);
  }

  /**
   * A new RTCPeerConnection with our camera + mic. If we are sharing our screen
   * (e.g. someone rejoined mid-share), the screen replaces the camera right
   * away: `replaceTrack` is allowed before any offer/answer too.
   */
  private createPeer(): void {
    this.peer.create(this.media.localStream());
    const screen = this.media.screenStream()?.getVideoTracks()[0];
    if (screen) void this.peer.replaceVideoTrack(screen);
  }

  private onPeerLeft(): void {
    this.peer.close();
    // `peerName` is kept until someone new arrives, so the UI can say "Bob left".
    this.noticesSubject.next({ kind: 'peer-left', name: this.peerName() ?? 'The other person' });
    this.state.set('peer-left');
    this.clearPeerLeftTimer();
    // Show "left" briefly, then wait for them (or someone else) on the same link.
    this.peerLeftTimer = setTimeout(() => {
      this.peerLeftTimer = null;
      if (this.state() === 'peer-left') this.state.set('waiting');
    }, PEER_LEFT_DELAY_MS);
  }

  private onRoomFull(): void {
    this.state.set('room-full');
  }

  private onConnectionState(connection: RTCPeerConnectionState): void {
    const state = this.state();
    if (connection === 'connected' && (state === 'connecting' || state === 'reconnecting')) {
      rtcLog('✅', '[call] in call: media is flowing peer-to-peer');
      this.state.set('in-call');
    } else if ((connection === 'disconnected' || connection === 'failed') && (state === 'in-call' || state === 'connecting')) {
      this.state.set('reconnecting');
    }
  }

  /** Stops listening and closes the peer connection (media is left alone). */
  private teardown(): void {
    this.subscriptions?.unsubscribe();
    this.subscriptions = null;
    this.clearPeerLeftTimer();
    this.peer.close();
    window.removeEventListener('pagehide', this.onPageHide);
    window.removeEventListener('beforeunload', this.onPageHide);
  }

  private clearPeerLeftTimer(): void {
    if (this.peerLeftTimer) clearTimeout(this.peerLeftTimer);
    this.peerLeftTimer = null;
  }
}
