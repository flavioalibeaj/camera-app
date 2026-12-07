import { effect, inject, Injectable, InjectionToken, signal } from '@angular/core';
import type { TurnConfig } from '../../../environments/app-environment';
import { environment } from '../../../environments/environment';
import type { SignalPayload } from '../models/signal-message';
import { rtcLog } from '../utils/rtc-log';
import { CallStats, summarizeStats } from '../utils/rtc-stats.util';
import { type SendLimits, withSendLimits } from '../utils/video-quality.util';
import { SignalingService } from './signaling.service';

/** The optional TURN server (from the environment file; a token so tests can set one). */
export const TURN_CONFIG = new InjectionToken<TurnConfig | undefined>('TURN_CONFIG', {
  providedIn: 'root',
  factory: () => environment.turn,
});

/**
 * ICE servers help the two browsers find a network path to each other.
 * - STUN: "what is my public IP:port?" Lets peers behind home routers (NAT)
 *   connect directly. Free, tiny, never sees your media.
 * - TURN (optional, spec §9): a relay for networks where no direct path works
 *   (strict firewalls, symmetric NAT, some mobile carriers). Media then flows
 *   THROUGH it, still encrypted: the relay can't decrypt it.
 *
 * `iceTransportPolicy: 'relay'` throws away every candidate except TURN ones:
 * the honest way to prove your TURN server works.
 */
export function buildRtcConfig(turn: TurnConfig | undefined, forceRelay: boolean): RTCConfiguration {
  const iceServers: RTCIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }];
  if (turn) iceServers.push({ urls: turn.urls, username: turn.username, credential: turn.credential });
  return { iceServers, iceTransportPolicy: forceRelay ? 'relay' : 'all' };
}

/** How often the debug numbers refresh while connected (spec §7.2). */
export const STATS_INTERVAL_MS = 2000;

/**
 * Owns the RTCPeerConnection: the browser object that negotiates and carries
 * the direct audio/video/data link to the other person.
 *
 * The dance (see README → "How a call connects"):
 *   offerer: createOffer → setLocalDescription → send ─┐
 *   answerer:          setRemoteDescription(offer) ◄──┘
 *                      createAnswer → setLocalDescription → send ─┐
 *   offerer: setRemoteDescription(answer) ◄────────────────────────┘
 *   both, in parallel: send/receive ICE candidates until a path works.
 *
 * One RTCPeerConnection = one call with one person. When the other person
 * leaves, it is closed and a NEW one is created for the next call.
 */
@Injectable({ providedIn: 'root' })
export class PeerConnectionService {
  private readonly signaling = inject(SignalingService);
  private readonly turn = inject(TURN_CONFIG);

  /** Is a TURN server configured? (The force-relay switch needs one.) */
  readonly hasTurn = !!this.turn;
  /** Debug: use ONLY the TURN relay. Kept for the following calls too. */
  readonly forceRelay = signal(false);

  /** The other person's audio + video. */
  readonly remoteStream = signal<MediaStream | null>(null);
  /** Overall result: new → connecting → connected (or disconnected / failed / closed). */
  readonly connectionState = signal<RTCPeerConnectionState>('new');
  /** The network-path search: new → checking → connected/completed (or disconnected / failed). */
  readonly iceConnectionState = signal<RTCIceConnectionState>('new');
  /** The offer/answer dance: stable → have-local-offer / have-remote-offer → stable. */
  readonly signalingState = signal<RTCSignalingState>('stable');
  /** The `chat` data channel (DataChannelService): chat, typing, receipts, mic/camera/recording state. */
  readonly dataChannel = signal<RTCDataChannel | null>(null);
  /** RTT, bitrate, candidate type… refreshed every 2 s while connected. */
  readonly stats = signal<CallStats | null>(null);
  /** Caps on the video we send (battery saver), or null for none. Kept for the following calls too. */
  readonly sendLimits = signal<SendLimits | null>(null);

  private pc: RTCPeerConnection | null = null;
  /** ICE candidates that arrived before the remote description. See `handleCandidate`. */
  private pendingCandidates: RTCIceCandidateInit[] = [];
  /** Signals are processed one at a time, in arrival order (see `handleSignal`). */
  private work: Promise<void> = Promise.resolve();
  private isOfferer = false;
  private iceRestarted = false;

  constructor() {
    // Sample getStats() while (and only while) media is flowing.
    effect((onCleanup) => {
      const pc = this.pc;
      if (this.connectionState() !== 'connected' || !pc) return;
      void this.sampleStats(pc);
      const timer = setInterval(() => void this.sampleStats(pc), STATS_INTERVAL_MS);
      onCleanup(() => clearInterval(timer));
    });
  }

  get hasConnection(): boolean {
    return this.pc !== null;
  }

  /**
   * Creates a fresh RTCPeerConnection and attaches our camera + mic to it.
   * Any previous connection is closed first.
   */
  create(localStream: MediaStream | null): void {
    this.close();
    const config = buildRtcConfig(this.turn, this.forceRelay());
    // (Logged without the TURN password.)
    rtcLog('🆕', '[pc] creating RTCPeerConnection', { servers: config.iceServers?.map((s) => s.urls), policy: config.iceTransportPolicy });
    const pc = new RTCPeerConnection(config);
    this.pc = pc;

    // 1. Attach every local track. Passing `localStream` too means the other
    //    side receives them grouped in one stream (`event.streams[0]`).
    localStream?.getTracks().forEach((track) => pc.addTrack(track, localStream));

    // 2. ICE: the browser discovers possible network paths ("candidates") one
    //    by one: your LAN address (host), your public address via STUN
    //    (srflx)… Each one is sent to the other side as soon as it's found
    //    ("trickle ICE"), instead of waiting for all of them.
    pc.onicecandidate = (event) => {
      if (this.pc !== pc) return;
      if (event.candidate) {
        rtcLog('🧊', `[pc] sending ICE candidate (${candidateType(event.candidate.candidate)})`);
        this.signaling.sendSignal({ candidate: event.candidate.toJSON() });
      } else {
        rtcLog('🧊', '[pc] ICE gathering complete');
      }
    };

    // 3. The other person's tracks arrive here (once per track: audio, video).
    pc.ontrack = (event) => {
      if (this.pc !== pc) return;
      rtcLog('🎥', `[pc] remote ${event.track.kind} track arrived`);
      const [stream] = event.streams;
      if (stream) {
        this.remoteStream.set(stream);
      } else {
        // Rare: a track sent without a stream. Collect it into our own stream.
        const own = this.remoteStream() ?? new MediaStream();
        own.addTrack(event.track);
        this.remoteStream.set(own);
      }
    };

    // 4. State changes: logged so you can watch the call come alive.
    pc.onsignalingstatechange = () => {
      if (this.pc !== pc) return;
      rtcLog('🧭', `[pc] signalingState → ${pc.signalingState}`);
      this.signalingState.set(pc.signalingState);
    };
    pc.oniceconnectionstatechange = () => {
      if (this.pc !== pc) return;
      rtcLog('❄️', `[pc] iceConnectionState → ${pc.iceConnectionState}`);
      this.iceConnectionState.set(pc.iceConnectionState);
      if (pc.iceConnectionState === 'failed') this.restartIceOnce(pc);
    };
    pc.onconnectionstatechange = () => {
      if (this.pc !== pc) return;
      rtcLog('🔗', `[pc] connectionState → ${pc.connectionState}`);
      this.connectionState.set(pc.connectionState);
      // The sender's encodings only exist once negotiated: apply the caps now.
      if (pc.connectionState === 'connected' && this.sendLimits()) void this.applySendLimits();
    };

    // 5. The answerer receives the data channel the offerer created.
    pc.ondatachannel = (event) => {
      if (this.pc !== pc) return;
      rtcLog('💬', `[pc] data channel "${event.channel.label}" received`);
      this.dataChannel.set(event.channel);
    };
  }

  /** Offerer side: called by whoever received `peer-joined`. */
  makeOffer(): Promise<void> {
    return this.enqueue(async (pc) => {
      this.isOfferer = true;

      // The data channel must exist BEFORE createOffer(): the offer then
      // describes it, and the other side gets it via `ondatachannel`.
      if (!this.dataChannel()) {
        this.dataChannel.set(pc.createDataChannel('chat', { ordered: true }));
      }

      // 1. Caller creates an offer: an SDP text describing the media it wants
      //    to send (tracks, codecs, the data channel, security fingerprints).
      const offer = await pc.createOffer();
      // 2. Apply it locally. This also starts ICE candidate gathering.
      await pc.setLocalDescription(offer);
      // 3. Send it to the other person through the signaling server.
      rtcLog('📤', '[pc] sending offer');
      this.signaling.sendSignal({ description: { type: offer.type, sdp: offer.sdp } });
    });
  }

  /**
   * Handles an offer, an answer or an ICE candidate from the other person.
   *
   * These are async browser operations. If two messages were handled at the
   * same time, a candidate could be applied while the offer is still being
   * set. Chaining them on one promise processes them strictly in order.
   */
  handleSignal(msg: SignalPayload): Promise<void> {
    return this.enqueue(async (pc) => {
      if (msg.description) await this.handleDescription(pc, msg.description);
      else if (msg.candidate) await this.handleCandidate(pc, msg.candidate);
    });
  }

  /**
   * Debug switch: relay-only on/off, during a call too.
   *
   * New rules alone change nothing: the current path stays in use. So we also
   * restart ICE (gather fresh candidates under the new policy) and send a new
   * offer carrying them. Whoever flips the switch makes that offer. If both
   * people flipped it in the same instant, the two offers would collide
   * ("glare"); fine for a debug toggle.
   */
  setForceRelay(on: boolean): void {
    if (on && !this.turn) return; // relay-only without TURN = no candidates at all
    this.forceRelay.set(on);
    const pc = this.pc;
    if (!pc) return; // applies to the next call
    rtcLog('🛰️', `[pc] force relay ${on ? 'ON' : 'off'}: new ICE policy, restarting ICE`);
    pc.setConfiguration(buildRtcConfig(this.turn, on));
    pc.restartIce();
    void this.makeOffer();
  }

  /**
   * Swaps the video we SEND (camera → other camera, camera → screen…).
   *
   * Every track added with `addTrack` gets an RTCRtpSender: the object that
   * encodes and sends that one track. `sender.replaceTrack(newTrack)` changes
   * its source in place:
   * - NO renegotiation: no new offer/answer, the connection is untouched;
   * - the other side keeps the same remote stream: only the frames change.
   * The alternative, `removeTrack` + `addTrack`, changes the session description,
   * needs a full offer/answer round trip, and freezes the video meanwhile.
   *
   * Resolves `false` when there's nothing to replace (no call yet): the next
   * `create()` simply attaches whatever track is current.
   */
  async replaceVideoTrack(track: MediaStreamTrack): Promise<boolean> {
    const sender = this.pc?.getSenders().find((s) => s.track?.kind === 'video');
    if (!sender) return false;
    rtcLog('🔀', `[pc] replacing the outgoing video track (${track.label || track.kind})`);
    await sender.replaceTrack(track);
    return true;
  }

  /**
   * Caps (or uncaps, with `null`) the video we send, during a call too.
   *
   * `RTCRtpSender.setParameters()` changes the encoder's settings in place:
   * like `replaceTrack`, no new offer/answer is needed. The caps belong to the
   * sender, not the track, so they also hold after a camera flip or while
   * sharing the screen.
   */
  setSendLimits(limits: SendLimits | null): Promise<void> {
    this.sendLimits.set(limits);
    return this.applySendLimits();
  }

  private async applySendLimits(): Promise<void> {
    const sender = this.pc?.getSenders().find((s) => s.track?.kind === 'video');
    if (!sender) return; // no call yet: applied once the next one connects
    const params = sender.getParameters();
    // Empty before negotiation (Firefox): `onconnectionstatechange` retries.
    if (!params.encodings?.length) return;
    params.encodings = withSendLimits(params.encodings, this.sendLimits());
    try {
      await sender.setParameters(params);
      rtcLog('🔋', `[pc] send limits ${this.sendLimits() ? 'on' : 'off'}`, this.sendLimits() ?? undefined);
    } catch (err) {
      console.warn('setParameters failed', err);
    }
  }

  /** Closes the connection and resets everything for the next call. */
  close(): void {
    const pc = this.pc;
    this.pc = null; // every handler checks `this.pc !== pc`, so late events are ignored
    if (pc) {
      rtcLog('🛑', '[pc] closing RTCPeerConnection');
      this.dataChannel()?.close();
      pc.close();
    }
    this.pendingCandidates = [];
    this.work = Promise.resolve();
    this.isOfferer = false;
    this.iceRestarted = false;
    this.remoteStream.set(null);
    this.dataChannel.set(null);
    this.stats.set(null);
    this.connectionState.set('new');
    this.iceConnectionState.set('new');
    this.signalingState.set('stable');
  }

  private async handleDescription(pc: RTCPeerConnection, description: RTCSessionDescriptionInit): Promise<void> {
    rtcLog('📥', `[pc] received ${description.type}`);
    // Apply what the other side described.
    await pc.setRemoteDescription(description);
    // Now candidates can be applied: first the ones that arrived too early.
    await this.flushPendingCandidates(pc);

    if (description.type === 'offer') {
      // Callee: answer with what WE will send/receive, apply it, send it back.
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      rtcLog('📤', '[pc] sending answer');
      this.signaling.sendSignal({ description: { type: answer.type, sdp: answer.sdp } });
    }
  }

  /**
   * ⚠️ Common beginner bug: candidates often arrive BEFORE the offer/answer has
   * been applied (they travel independently through the server). Calling
   * `addIceCandidate` without a remote description throws InvalidStateError
   * and the candidate is lost, sometimes the only one that would have worked.
   * So we park early candidates and apply them right after setRemoteDescription.
   */
  private async handleCandidate(pc: RTCPeerConnection, candidate: RTCIceCandidateInit): Promise<void> {
    if (!pc.remoteDescription) {
      rtcLog('⏳', '[pc] ICE candidate arrived early: queued until the remote description is set');
      this.pendingCandidates.push(candidate);
      return;
    }
    rtcLog('🧊', `[pc] adding remote ICE candidate (${candidateType(candidate.candidate)})`);
    await pc.addIceCandidate(candidate);
  }

  private async flushPendingCandidates(pc: RTCPeerConnection): Promise<void> {
    const queued = this.pendingCandidates;
    this.pendingCandidates = [];
    if (queued.length) rtcLog('🧊', `[pc] applying ${queued.length} queued ICE candidate(s)`);
    for (const candidate of queued) {
      try {
        await pc.addIceCandidate(candidate);
      } catch (err) {
        console.warn('Could not add queued ICE candidate', err);
      }
    }
  }

  /**
   * ICE "failed" = no network path works any more (e.g. Wi-Fi → mobile data).
   * `restartIce()` gathers fresh candidates; a new offer carries them over.
   * Only the offerer does this, so both sides never send offers at the same
   * time ("glare"). Once per connection, to avoid an endless loop.
   */
  private restartIceOnce(pc: RTCPeerConnection): void {
    if (!this.isOfferer || this.iceRestarted) return;
    this.iceRestarted = true;
    rtcLog('🔁', '[pc] ICE failed: restarting ICE and renegotiating');
    pc.restartIce();
    void this.makeOffer();
  }

  private async sampleStats(pc: RTCPeerConnection): Promise<void> {
    try {
      const report = await pc.getStats();
      if (this.pc !== pc) return; // closed meanwhile
      this.stats.set(summarizeStats(report, this.stats()));
    } catch (err) {
      console.warn('getStats failed', err);
    }
  }

  /** Runs `task` after every earlier one, on the current connection only. */
  private enqueue(task: (pc: RTCPeerConnection) => Promise<void>): Promise<void> {
    const pc = this.pc;
    if (!pc) return Promise.resolve();
    const next = this.work.then(async () => {
      if (this.pc !== pc) return; // closed in the meantime
      try {
        await task(pc);
      } catch (err) {
        console.error('WebRTC negotiation step failed', err);
      }
    });
    this.work = next;
    return next;
  }
}

/** "candidate:… typ host …" → "host" (host = LAN, srflx = public via STUN, relay = TURN). */
function candidateType(candidate: string | undefined): string {
  return candidate?.match(/ typ (\w+)/)?.[1] ?? 'unknown';
}
