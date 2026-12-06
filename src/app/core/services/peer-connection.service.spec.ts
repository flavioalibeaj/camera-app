import { TestBed } from '@angular/core/testing';
import { buildRtcConfig, PeerConnectionService, STATS_INTERVAL_MS, TURN_CONFIG } from './peer-connection.service';
import { SignalingService } from './signaling.service';

/** Records every call so tests can check the order of WebRTC steps. */
class FakeRTCPeerConnection {
  static instances: FakeRTCPeerConnection[] = [];
  readonly calls: string[] = [];

  localDescription: RTCSessionDescriptionInit | null = null;
  remoteDescription: RTCSessionDescriptionInit | null = null;
  signalingState: RTCSignalingState = 'stable';
  iceConnectionState: RTCIceConnectionState = 'new';
  connectionState: RTCPeerConnectionState = 'new';

  onicecandidate: ((e: { candidate: unknown }) => void) | null = null;
  ontrack: ((e: { track: { kind: string }; streams: MediaStream[] }) => void) | null = null;
  onsignalingstatechange: (() => void) | null = null;
  oniceconnectionstatechange: (() => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  ondatachannel: ((e: { channel: unknown }) => void) | null = null;

  readonly senders: {
    track: { kind: string };
    replaceTrack: ReturnType<typeof vi.fn>;
    encodings: RTCRtpEncodingParameters[];
    getParameters: () => RTCRtpSendParameters;
    setParameters: ReturnType<typeof vi.fn>;
  }[] = [];
  readonly addTrack = vi.fn((track: { kind: string }) => {
    this.calls.push(`addTrack:${track.kind}`);
    const sender = {
      track,
      replaceTrack: vi.fn(async (t: { kind: string }) => {
        sender.track = t;
      }),
      // Like a real sender: one encoding once negotiated.
      encodings: [{ active: true }] as RTCRtpEncodingParameters[],
      getParameters: () => ({ transactionId: 't1', encodings: sender.encodings }) as unknown as RTCRtpSendParameters,
      setParameters: vi.fn(async (p: RTCRtpSendParameters) => {
        sender.encodings = p.encodings;
      }),
    };
    this.senders.push(sender);
  });
  getSenders() {
    return this.senders;
  }
  readonly addIceCandidate = vi.fn(async (c: RTCIceCandidateInit) => {
    if (!this.remoteDescription) throw new Error('InvalidStateError: no remote description');
    this.calls.push(`addIceCandidate:${c.candidate}`);
  });
  readonly restartIce = vi.fn(() => this.calls.push('restartIce'));
  readonly setConfiguration = vi.fn((c: RTCConfiguration) => this.calls.push(`setConfiguration:${c.iceTransportPolicy}`));
  readonly getStats = vi.fn(async () => new Map([['CP1', { id: 'CP1', type: 'candidate-pair', timestamp: 1, nominated: true, state: 'succeeded', currentRoundTripTime: 0.05 }]]));
  readonly close = vi.fn(() => this.calls.push('close'));
  readonly channel = { label: 'chat', close: vi.fn() };

  constructor(public config: RTCConfiguration) {
    FakeRTCPeerConnection.instances.push(this);
  }

  createDataChannel(label: string) {
    this.calls.push(`createDataChannel:${label}`);
    return this.channel;
  }
  async createOffer() {
    this.calls.push('createOffer');
    return { type: 'offer' as const, sdp: 'offer-sdp' };
  }
  async createAnswer() {
    this.calls.push('createAnswer');
    return { type: 'answer' as const, sdp: 'answer-sdp' };
  }
  async setLocalDescription(d: RTCSessionDescriptionInit) {
    this.calls.push(`setLocalDescription:${d.type}`);
    this.localDescription = d;
  }
  async setRemoteDescription(d: RTCSessionDescriptionInit) {
    this.calls.push(`setRemoteDescription:${d.type}`);
    this.remoteDescription = d;
  }
}

function fakeStream(kinds = ['audio', 'video']): MediaStream {
  const tracks = kinds.map((kind) => ({ kind }));
  return { getTracks: () => tracks } as unknown as MediaStream;
}

const candidate = (n: number): RTCIceCandidateInit => ({
  candidate: `candidate:${n} 1 udp 2122260223 192.168.1.${n} 5000${n} typ host`,
  sdpMid: '0',
  sdpMLineIndex: 0,
});

describe('PeerConnectionService', () => {
  let service: PeerConnectionService;
  let sendSignal: ReturnType<typeof vi.fn>;
  const pc = () => FakeRTCPeerConnection.instances.at(-1)!;

  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    FakeRTCPeerConnection.instances = [];
    vi.stubGlobal('RTCPeerConnection', FakeRTCPeerConnection);
    sendSignal = vi.fn();
    TestBed.configureTestingModule({
      providers: [{ provide: SignalingService, useValue: { sendSignal } }],
    });
    service = TestBed.inject(PeerConnectionService);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('create() uses the STUN config and adds every local track', () => {
    service.create(fakeStream());

    expect(pc().config).toEqual({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }], iceTransportPolicy: 'all' });
    expect(service.hasTurn).toBe(false);
    expect(pc().calls).toEqual(['addTrack:audio', 'addTrack:video']);
    expect(service.hasConnection).toBe(true);
  });

  it('the initiator creates the chat channel, then an offer, and sends it', async () => {
    service.create(fakeStream());
    await service.makeOffer();

    expect(pc().calls.slice(2)).toEqual(['createDataChannel:chat', 'createOffer', 'setLocalDescription:offer']);
    expect(sendSignal).toHaveBeenCalledWith({ description: { type: 'offer', sdp: 'offer-sdp' } });
    expect(service.dataChannel()).toBe(pc().channel);
  });

  it('the callee answers an offer', async () => {
    service.create(fakeStream());
    await service.handleSignal({ description: { type: 'offer', sdp: 'remote-offer' } });

    expect(pc().calls.slice(2)).toEqual(['setRemoteDescription:offer', 'createAnswer', 'setLocalDescription:answer']);
    expect(sendSignal).toHaveBeenCalledWith({ description: { type: 'answer', sdp: 'answer-sdp' } });
  });

  it('the offerer applies the answer without answering back', async () => {
    service.create(fakeStream());
    await service.makeOffer();
    sendSignal.mockClear();

    await service.handleSignal({ description: { type: 'answer', sdp: 'remote-answer' } });
    expect(pc().calls.at(-1)).toBe('setRemoteDescription:answer');
    expect(sendSignal).not.toHaveBeenCalled();
  });

  it('queues ICE candidates that arrive before the remote description, then applies them', async () => {
    service.create(fakeStream());

    // Candidates overtake the offer: without the queue, addIceCandidate would throw.
    await service.handleSignal({ candidate: candidate(1) });
    await service.handleSignal({ candidate: candidate(2) });
    expect(pc().addIceCandidate).not.toHaveBeenCalled();

    await service.handleSignal({ description: { type: 'offer', sdp: 'remote-offer' } });
    expect(pc().calls.slice(2, 5)).toEqual([
      'setRemoteDescription:offer',
      `addIceCandidate:${candidate(1).candidate}`,
      `addIceCandidate:${candidate(2).candidate}`,
    ]);

    // Later candidates are applied right away.
    await service.handleSignal({ candidate: candidate(3) });
    expect(pc().calls.at(-1)).toBe(`addIceCandidate:${candidate(3).candidate}`);
  });

  it('processes signals in order even when not awaited', async () => {
    service.create(fakeStream());
    void service.handleSignal({ candidate: candidate(1) });
    const last = service.handleSignal({ description: { type: 'offer', sdp: 'remote-offer' } });
    await last;

    expect(pc().addIceCandidate).toHaveBeenCalledTimes(1);
    expect(pc().calls).toContain(`addIceCandidate:${candidate(1).candidate}`);
  });

  it('sends each local ICE candidate through signaling', () => {
    service.create(fakeStream());
    const json = candidate(7);
    pc().onicecandidate?.({ candidate: { candidate: json.candidate, toJSON: () => json } });
    pc().onicecandidate?.({ candidate: null }); // "gathering complete": nothing to send

    expect(sendSignal).toHaveBeenCalledTimes(1);
    expect(sendSignal).toHaveBeenCalledWith({ candidate: json });
  });

  it('ontrack exposes the remote stream', () => {
    service.create(fakeStream());
    const remote = { id: 'remote' } as unknown as MediaStream;
    pc().ontrack?.({ track: { kind: 'video' }, streams: [remote] });

    expect(service.remoteStream()).toBe(remote);
  });

  it('mirrors the three state machines into signals', () => {
    service.create(fakeStream());
    pc().connectionState = 'connected';
    pc().onconnectionstatechange?.();
    pc().iceConnectionState = 'checking';
    pc().oniceconnectionstatechange?.();
    pc().signalingState = 'have-local-offer';
    pc().onsignalingstatechange?.();

    expect(service.connectionState()).toBe('connected');
    expect(service.iceConnectionState()).toBe('checking');
    expect(service.signalingState()).toBe('have-local-offer');
  });

  it('the callee receives the data channel', () => {
    service.create(fakeStream());
    const channel = { label: 'chat' };
    pc().ondatachannel?.({ channel });

    expect(service.dataChannel()).toBe(channel);
  });

  it('on ICE failure the offerer restarts ICE and re-offers, once', async () => {
    service.create(fakeStream());
    await service.makeOffer();
    sendSignal.mockClear();

    pc().iceConnectionState = 'failed';
    pc().oniceconnectionstatechange?.();
    pc().oniceconnectionstatechange?.(); // a second "failed" must not loop
    await vi.waitFor(() => expect(sendSignal).toHaveBeenCalledWith({ description: { type: 'offer', sdp: 'offer-sdp' } }));
    expect(pc().restartIce).toHaveBeenCalledTimes(1);
    expect(sendSignal).toHaveBeenCalledTimes(1);
  });

  it('the answerer does not restart ICE (avoids both sides offering at once)', () => {
    service.create(fakeStream());
    pc().iceConnectionState = 'failed';
    pc().oniceconnectionstatechange?.();

    expect(pc().restartIce).not.toHaveBeenCalled();
  });

  it('close() closes the channel and pc, resets the signals, and ignores late events', async () => {
    service.create(fakeStream());
    await service.makeOffer();
    pc().ontrack?.({ track: { kind: 'video' }, streams: [{} as MediaStream] });
    pc().connectionState = 'connected';
    pc().onconnectionstatechange?.();
    const old = pc();

    service.close();

    expect(old.channel.close).toHaveBeenCalled();
    expect(old.close).toHaveBeenCalled();
    expect(service.hasConnection).toBe(false);
    expect(service.remoteStream()).toBeNull();
    expect(service.dataChannel()).toBeNull();
    expect(service.connectionState()).toBe('new');

    old.connectionState = 'failed';
    old.onconnectionstatechange?.(); // a late event from the closed pc
    expect(service.connectionState()).toBe('new');
  });

  it("replaceVideoTrack() swaps the video sender's track, without renegotiating", async () => {
    service.create(fakeStream());
    const screen = { kind: 'video', label: 'screen' } as MediaStreamTrack;

    expect(await service.replaceVideoTrack(screen)).toBe(true);

    const [audio, video] = pc().senders;
    expect(video.replaceTrack).toHaveBeenCalledWith(screen);
    expect(audio.replaceTrack).not.toHaveBeenCalled();
    expect(pc().calls).not.toContain('createOffer'); // no new offer/answer
    expect(sendSignal).not.toHaveBeenCalled();
  });

  it('replaceVideoTrack() returns false when there is no call (yet)', async () => {
    expect(await service.replaceVideoTrack({ kind: 'video' } as MediaStreamTrack)).toBe(false);
    service.create(fakeStream(['audio']));
    expect(await service.replaceVideoTrack({ kind: 'video' } as MediaStreamTrack)).toBe(false);
  });

  describe('send limits (battery saver)', () => {
    const LIMITS = { maxBitrate: 600_000, maxFramerate: 20 };
    const videoSender = () => pc().senders.find((s) => s.track.kind === 'video')!;

    it('caps the video sender live, and removes the cap again, without renegotiating', async () => {
      service.create(fakeStream());

      await service.setSendLimits(LIMITS);
      expect(videoSender().encodings).toEqual([{ active: true, ...LIMITS }]);
      // Only the video: the audio sender is left alone.
      expect(pc().senders.find((s) => s.track.kind === 'audio')!.setParameters).not.toHaveBeenCalled();

      await service.setSendLimits(null);
      expect(videoSender().encodings).toEqual([{ active: true }]);
      expect(pc().calls).not.toContain('createOffer');
    });

    it('set before the call: applied once the connection is up', async () => {
      await service.setSendLimits(LIMITS); // no connection yet: nothing to do
      service.create(fakeStream());
      expect(videoSender().setParameters).not.toHaveBeenCalled();

      pc().connectionState = 'connected';
      pc().onconnectionstatechange!();
      await vi.waitFor(() => expect(videoSender().encodings).toEqual([{ active: true, ...LIMITS }]));
    });

    it('waits when the encodings are not negotiated yet (Firefox)', async () => {
      service.create(fakeStream());
      videoSender().encodings = [];

      await service.setSendLimits(LIMITS);
      expect(videoSender().setParameters).not.toHaveBeenCalled();
    });

    it('a failing setParameters does not break the call', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      service.create(fakeStream());
      videoSender().setParameters.mockRejectedValueOnce(new Error('InvalidModificationError'));

      await expect(service.setSendLimits(LIMITS)).resolves.toBeUndefined();
      expect(warn).toHaveBeenCalled();
    });
  });

  it('polls getStats every 2 s while connected, and stops when the call closes', async () => {
    vi.useFakeTimers();
    service.create(fakeStream());
    TestBed.tick();
    expect(pc().getStats).not.toHaveBeenCalled(); // not connected yet

    pc().connectionState = 'connected';
    pc().onconnectionstatechange!();
    TestBed.tick();
    expect(pc().getStats).toHaveBeenCalledTimes(1); // right away
    await vi.waitFor(() => expect(service.stats()?.roundTripTimeMs).toBe(50));

    vi.advanceTimersByTime(STATS_INTERVAL_MS * 2);
    expect(pc().getStats).toHaveBeenCalledTimes(3);

    const closed = pc();
    service.close();
    TestBed.tick();
    vi.advanceTimersByTime(STATS_INTERVAL_MS * 3);
    expect(closed.getStats).toHaveBeenCalledTimes(3);
    expect(service.stats()).toBeNull();
    vi.useRealTimers();
  });

  it('create() replaces an existing connection with a fresh one', () => {
    service.create(fakeStream());
    const first = pc();
    service.create(fakeStream());

    expect(first.close).toHaveBeenCalled();
    expect(FakeRTCPeerConnection.instances).toHaveLength(2);
  });

  describe('TURN and force relay', () => {
    const turn = { urls: 'turn:192.168.1.42:3478', username: 'demo', credential: 'secret' };

    function withTurn(): PeerConnectionService {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          { provide: SignalingService, useValue: { sendSignal } },
          { provide: TURN_CONFIG, useValue: turn },
        ],
      });
      return TestBed.inject(PeerConnectionService);
    }

    it('buildRtcConfig: STUN only, STUN + TURN, and relay-only', () => {
      expect(buildRtcConfig(undefined, false).iceServers).toEqual([{ urls: 'stun:stun.l.google.com:19302' }]);
      expect(buildRtcConfig(turn, false)).toEqual({
        iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, turn],
        iceTransportPolicy: 'all',
      });
      expect(buildRtcConfig(turn, true).iceTransportPolicy).toBe('relay');
    });

    it('a configured TURN server is used by new connections', () => {
      const peer = withTurn();
      peer.create(fakeStream());

      expect(peer.hasTurn).toBe(true);
      expect(pc().config.iceServers).toContainEqual(turn);
    });

    it('force relay mid-call: new policy, ICE restart, then a new offer', async () => {
      const peer = withTurn();
      peer.create(fakeStream());

      peer.setForceRelay(true);
      await vi.waitFor(() => expect(sendSignal).toHaveBeenCalled());

      expect(pc().calls).toEqual(expect.arrayContaining(['setConfiguration:relay', 'restartIce', 'createOffer']));
      const order = ['setConfiguration:relay', 'restartIce', 'createOffer'].map((c) => pc().calls.indexOf(c));
      expect(order).toEqual([...order].sort((a, b) => a - b));
      expect(peer.forceRelay()).toBe(true);
    });

    it('the choice is kept for the next connection', () => {
      const peer = withTurn();
      peer.setForceRelay(true); // no call yet: just remembered
      peer.create(fakeStream());

      expect(pc().config.iceTransportPolicy).toBe('relay');
    });

    it('is refused without a TURN server', () => {
      service.create(fakeStream());
      service.setForceRelay(true);

      expect(service.forceRelay()).toBe(false);
      expect(pc().setConfiguration).not.toHaveBeenCalled();
    });
  });
});
