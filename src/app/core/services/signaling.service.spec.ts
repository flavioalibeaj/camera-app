import { TestBed } from '@angular/core/testing';
import type { SignalPayload } from '../models/signal-message';
import type { io as ioType } from 'socket.io-client';
import { connectSignaling, SignalingService, SignalingSocket, SOCKET_FACTORY } from './signaling.service';

/** A stand-in for a Socket.IO client socket: no network, fully controllable. */
class FakeSocket {
  connected = false;
  readonly emit = vi.fn();
  readonly disconnect = vi.fn(() => {
    this.connected = false;
  });
  private readonly handlers = new Map<string, ((payload?: unknown) => void)[]>();

  on(event: string, handler: (payload?: unknown) => void): this {
    this.handlers.set(event, [...(this.handlers.get(event) ?? []), handler]);
    return this;
  }

  /** Simulates the server sending us `event`. */
  receive(event: string, payload?: unknown): void {
    this.handlers.get(event)?.forEach((h) => h(payload));
  }

  /** Simulates a (re)connection. */
  simulateConnect(): void {
    this.connected = true;
    this.receive('connect');
  }
}

describe('SignalingService', () => {
  let socket: FakeSocket;
  let service: SignalingService;

  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    socket = new FakeSocket();
    TestBed.configureTestingModule({
      providers: [{ provide: SOCKET_FACTORY, useValue: () => socket as unknown as SignalingSocket }],
    });
    service = TestBed.inject(SignalingService);
  });

  afterEach(() => vi.restoreAllMocks());

  it('sends join with the room and name once connected', () => {
    service.join('abc-defg-hij', 'Alice');
    expect(socket.emit).not.toHaveBeenCalled(); // not connected yet

    socket.simulateConnect();
    expect(socket.emit).toHaveBeenCalledTimes(1);
    expect(socket.emit).toHaveBeenCalledWith('join', { roomId: 'abc-defg-hij', name: 'Alice' });
  });

  it('sends join immediately when already connected', () => {
    service.connect();
    socket.simulateConnect();
    service.join('abc-defg-hij', 'Alice');

    expect(socket.emit).toHaveBeenCalledWith('join', { roomId: 'abc-defg-hij', name: 'Alice' });
  });

  it('re-joins the room after a reconnect', () => {
    service.join('abc-defg-hij', 'Alice');
    socket.simulateConnect();
    socket.connected = false; // network drop…
    socket.simulateConnect(); // …and Socket.IO reconnects

    expect(socket.emit.mock.calls.filter(([e]) => e === 'join')).toHaveLength(2);
  });

  it('turns server events into typed observables', () => {
    const seen: string[] = [];
    service.joined$.subscribe((p) => seen.push(`joined:${p.isInitiator}`));
    service.peerJoined$.subscribe((p) => seen.push(`peer-joined:${p.name}`));
    service.roomFull$.subscribe((p) => seen.push(`room-full:${p.roomId}`));
    service.signal$.subscribe((p) => seen.push(`signal:${p.description?.type}`));
    service.peerLeft$.subscribe(() => seen.push('peer-left'));
    service.connect();

    socket.receive('joined', { roomId: 'r-1', isInitiator: true });
    socket.receive('peer-joined', { name: 'Bob' });
    socket.receive('room-full', { roomId: 'r-1' });
    socket.receive('signal', { description: { type: 'offer', sdp: 'v=0' } });
    socket.receive('peer-left');

    expect(seen).toEqual(['joined:true', 'peer-joined:Bob', 'room-full:r-1', 'signal:offer', 'peer-left']);
  });

  it('sendSignal emits the payload unchanged', () => {
    service.connect();
    const msg: SignalPayload = { candidate: { candidate: 'candidate:1 1 udp 1 1.2.3.4 5 typ host', sdpMid: '0' } };
    service.sendSignal(msg);

    expect(socket.emit).toHaveBeenCalledWith('signal', msg);
  });

  it('leave sends leave and stops re-joining', () => {
    service.join('abc-defg-hij', 'Alice');
    socket.simulateConnect();
    service.leave();
    expect(socket.emit).toHaveBeenCalledWith('leave');

    socket.simulateConnect(); // a later reconnect must NOT put us back in the room
    expect(socket.emit.mock.calls.filter(([e]) => e === 'join')).toHaveLength(1);
  });

  it('disconnect closes the socket; connect creates a new one later', () => {
    service.connect();
    const first = socket;
    service.disconnect();
    expect(first.disconnect).toHaveBeenCalled();

    socket = new FakeSocket(); // the factory hands out this one next time
    service.join('abc-defg-hij', 'Bob');
    socket.simulateConnect();
    expect(socket.emit).toHaveBeenCalledWith('join', { roomId: 'abc-defg-hij', name: 'Bob' });
    expect(first.emit).not.toHaveBeenCalled();
  });
});

describe('connectSignaling', () => {
  let io: ReturnType<typeof vi.fn>;
  beforeEach(() => (io = vi.fn(() => ({}))));
  const connect = () => io as unknown as typeof ioType;

  it('connects to the page origin when no URL is configured (dev proxy)', () => {
    connectSignaling(undefined, connect());
    expect(io).toHaveBeenCalledWith({ reconnection: true, autoConnect: true });
  });

  it('connects to a configured signaling server (a deploy)', () => {
    connectSignaling('https://signal.example.com', connect());
    expect(io).toHaveBeenCalledWith('https://signal.example.com', { reconnection: true, autoConnect: true });
  });
});
