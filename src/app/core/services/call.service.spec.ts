import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import type { JoinedPayload, PeerJoinedPayload, RoomFullPayload, SignalPayload } from '../models/signal-message';
import { CallService, PEER_LEFT_DELAY_MS } from './call.service';
import { ChatService } from './chat.service';
import { RemoteStateService } from './remote-state.service';
import { MediaService } from './media.service';
import { PeerConnectionService } from './peer-connection.service';
import { SignalingService } from './signaling.service';

const stream = { id: 'local' } as unknown as MediaStream;

class FakeMedia {
  localStream = signal<MediaStream | null>(null);
  start = vi.fn(async () => {
    this.localStream.set(stream);
    return true;
  });
  stopAll = vi.fn(() => this.localStream.set(null));
  screenStream = signal<MediaStream | null>(null);
}

class FakeSignaling {
  joined$ = new Subject<JoinedPayload>();
  peerJoined$ = new Subject<PeerJoinedPayload>();
  roomFull$ = new Subject<RoomFullPayload>();
  signal$ = new Subject<SignalPayload>();
  peerLeft$ = new Subject<void>();
  connect = vi.fn();
  join = vi.fn();
  leave = vi.fn();
  disconnect = vi.fn();
}

class FakePeer {
  connectionState = signal<RTCPeerConnectionState>('new');
  hasConnection = false;
  create = vi.fn(() => (this.hasConnection = true));
  makeOffer = vi.fn(async () => undefined);
  handleSignal = vi.fn(async () => undefined);
  close = vi.fn(() => (this.hasConnection = false));
  replaceVideoTrack = vi.fn(async () => true);
}

describe('CallService', () => {
  let call: CallService;
  let media: FakeMedia;
  let signaling: FakeSignaling;
  let peer: FakePeer;
  let chat: { reset: ReturnType<typeof vi.fn> };
  let remoteState: { reset: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    media = new FakeMedia();
    signaling = new FakeSignaling();
    peer = new FakePeer();
    chat = { reset: vi.fn() };
    remoteState = { reset: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        { provide: MediaService, useValue: media },
        { provide: SignalingService, useValue: signaling },
        { provide: PeerConnectionService, useValue: peer },
        { provide: ChatService, useValue: chat },
        { provide: RemoteStateService, useValue: remoteState },
      ],
    });
    call = TestBed.inject(CallService);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  /** Changes the fake pc's connectionState and lets the CallService effect react. */
  function connection(state: RTCPeerConnectionState): void {
    peer.connectionState.set(state);
    TestBed.tick();
  }

  it('goes idle → getting-media → waiting → connecting → in-call → peer-left → waiting', async () => {
    vi.useFakeTimers();
    const seen: string[] = [call.state()];

    const starting = call.start('abc-defg-hij', 'Alice');
    seen.push(call.state());
    await starting;
    expect(signaling.join).toHaveBeenCalledWith('abc-defg-hij', 'Alice');

    signaling.joined$.next({ roomId: 'abc-defg-hij', isInitiator: true });
    seen.push(call.state());

    signaling.peerJoined$.next({ name: 'Bob' });
    seen.push(call.state());
    expect(peer.create).toHaveBeenCalledWith(stream);
    expect(peer.makeOffer).toHaveBeenCalled();
    expect(call.peerName()).toBe('Bob');

    connection('connected');
    seen.push(call.state());

    signaling.peerLeft$.next();
    seen.push(call.state());
    expect(peer.close).toHaveBeenCalled();

    vi.advanceTimersByTime(PEER_LEFT_DELAY_MS);
    seen.push(call.state());

    expect(seen).toEqual(['idle', 'getting-media', 'waiting', 'connecting', 'in-call', 'peer-left', 'waiting']);
  });

  it('a new pc is created when someone rejoins', async () => {
    await call.start('abc-defg-hij', 'Alice');
    signaling.joined$.next({ roomId: 'abc-defg-hij', isInitiator: true });
    signaling.peerJoined$.next({ name: 'Bob' });
    signaling.peerLeft$.next();
    signaling.peerJoined$.next({ name: 'Carol' });

    expect(peer.create).toHaveBeenCalledTimes(2);
    expect(peer.makeOffer).toHaveBeenCalledTimes(2);
    expect(call.state()).toBe('connecting');
    expect(call.peerName()).toBe('Carol');
  });

  it('someone joining while you share your screen receives the screen, not the camera', async () => {
    await call.start('abc-defg-hij', 'Alice');
    signaling.joined$.next({ roomId: 'abc-defg-hij', isInitiator: true });
    signaling.peerJoined$.next({ name: 'Bob' });
    expect(peer.replaceVideoTrack).not.toHaveBeenCalled(); // camera: nothing to replace

    const screenTrack = { kind: 'video' } as MediaStreamTrack;
    media.screenStream.set({ getVideoTracks: () => [screenTrack] } as unknown as MediaStream);
    signaling.peerLeft$.next();
    signaling.peerJoined$.next({ name: 'Carol' });

    expect(peer.replaceVideoTrack).toHaveBeenCalledWith(screenTrack);
  });

  it('the second person creates the pc and waits for the offer', async () => {
    await call.start('abc-defg-hij', 'Bob');
    signaling.joined$.next({ roomId: 'abc-defg-hij', isInitiator: false, peerName: 'Alice' });

    expect(call.state()).toBe('connecting');
    expect(call.peerName()).toBe('Alice');
    expect(peer.create).toHaveBeenCalledWith(stream);
    expect(peer.makeOffer).not.toHaveBeenCalled();

    const offer: SignalPayload = { description: { type: 'offer', sdp: 'x' } };
    signaling.signal$.next(offer);
    expect(peer.handleSignal).toHaveBeenCalledWith(offer);
  });

  it('reuses the lobby stream instead of asking for the camera again', async () => {
    media.localStream.set(stream);
    await call.start('abc-defg-hij', 'Alice');

    expect(media.start).not.toHaveBeenCalled();
  });

  it('goes to error when the camera cannot start', async () => {
    media.start.mockResolvedValueOnce(false);
    await call.start('abc-defg-hij', 'Alice');

    expect(call.state()).toBe('error');
    expect(signaling.join).not.toHaveBeenCalled();
  });

  it('shows room-full', async () => {
    await call.start('abc-defg-hij', 'Carol');
    signaling.roomFull$.next({ roomId: 'abc-defg-hij' });

    expect(call.state()).toBe('room-full');
  });

  it('a dropped connection shows reconnecting, then in-call again', async () => {
    await call.start('abc-defg-hij', 'Alice');
    signaling.peerJoined$.next({ name: 'Bob' });
    connection('connected');
    connection('disconnected');
    expect(call.state()).toBe('reconnecting');

    connection('connected');
    expect(call.state()).toBe('in-call');
  });

  it('hangUp → ended: leaves, closes the pc, stops media, forgets the chat, stops listening', async () => {
    await call.start('abc-defg-hij', 'Alice');
    signaling.peerJoined$.next({ name: 'Bob' });

    call.hangUp();

    expect(call.state()).toBe('ended');
    expect(signaling.leave).toHaveBeenCalled();
    expect(signaling.disconnect).toHaveBeenCalled();
    expect(peer.close).toHaveBeenCalled();
    expect(media.stopAll).toHaveBeenCalled();
    expect(chat.reset).toHaveBeenCalled();
    expect(remoteState.reset).toHaveBeenCalled();

    signaling.peerJoined$.next({ name: 'Carol' }); // no longer listening
    expect(call.state()).toBe('ended');
  });

  it('emits joined/left notices with the other person’s name', async () => {
    const notices: string[] = [];
    call.notices$.subscribe((n) => notices.push(`${n.kind}:${n.name}`));

    await call.start('abc-defg-hij', 'Alice');
    signaling.joined$.next({ roomId: 'abc-defg-hij', isInitiator: true }); // alone: no notice
    signaling.peerJoined$.next({ name: 'Bob' });
    signaling.peerLeft$.next();

    await call.start('abc-defg-hij', 'Carol'); // second person: told who is already there
    signaling.joined$.next({ roomId: 'abc-defg-hij', isInitiator: false, peerName: 'Alice' });

    expect(notices).toEqual(['peer-joined:Bob', 'peer-left:Bob', 'peer-joined:Alice']);
    call.hangUp();
  });

  it('closing the tab sends leave', async () => {
    await call.start('abc-defg-hij', 'Alice');
    window.dispatchEvent(new Event('pagehide'));

    expect(signaling.leave).toHaveBeenCalled();
    call.hangUp();
  });
});
