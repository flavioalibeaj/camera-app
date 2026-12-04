/**
 * End-to-end: a real server on a random port, and real Socket.IO clients,
 * exactly like browsers would connect (minus the WebRTC part).
 */
import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { io as connect, type Socket } from 'socket.io-client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ClientToServerEvents, ServerToClientEvents, SignalPayload } from '../src/events.js';
import { createSignalingServer, type SignalingServer } from '../src/signaling.js';

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;
type EventName = keyof ServerToClientEvents;

const ROOM = 'abc-defg-hij';

let httpServer: HttpServer;
let io: SignalingServer;
let url: string;
const clients: Client[] = [];

beforeEach(async () => {
  httpServer = createServer();
  io = createSignalingServer(httpServer, { log: () => {} });
  // Port 0 = "any free port", so tests never clash with `npm run dev` on 3001.
  await new Promise<void>((resolve) => httpServer.listen(0, resolve));
  url = `http://localhost:${(httpServer.address() as AddressInfo).port}`;
});

afterEach(async () => {
  clients.splice(0).forEach((c) => c.disconnect());
  await io.close(); // also closes httpServer
});

/** Connects a new client and waits until the connection is open. */
async function newClient(): Promise<Client> {
  const client: Client = connect(url, { forceNew: true, transports: ['websocket'] });
  clients.push(client);
  await new Promise<void>((resolve, reject) => {
    client.once('connect', resolve);
    client.once('connect_error', reject);
  });
  return client;
}

/** Resolves with the payload of the next `event`, or fails after `ms`. */
function waitFor<E extends EventName>(client: Client, event: E, ms = 1000): Promise<Parameters<ServerToClientEvents[E]>[0]> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for "${event}"`)), ms);
    // Socket.IO's typed `once` is hard to express generically, hence the cast.
    (client as unknown as { once: (e: string, cb: (p: unknown) => void) => void }).once(event, (payload) => {
      clearTimeout(timer);
      resolve(payload as Parameters<ServerToClientEvents[E]>[0]);
    });
  });
}

/** Resolves true if `event` does NOT arrive within `ms`. */
function staysSilent(client: Client, event: EventName, ms = 200): Promise<boolean> {
  return waitFor(client, event, ms).then(
    () => false,
    () => true,
  );
}

/** Two clients in the same room: A (initiator) and B. */
async function joinPair(): Promise<{ a: Client; b: Client }> {
  const a = await newClient();
  const aJoined = waitFor(a, 'joined');
  a.emit('join', { roomId: ROOM, name: 'Alice' });
  await aJoined;

  const b = await newClient();
  const aSeesPeer = waitFor(a, 'peer-joined');
  const bJoined = waitFor(b, 'joined');
  b.emit('join', { roomId: ROOM, name: 'Bob' });
  await Promise.all([aSeesPeer, bJoined]);
  return { a, b };
}

describe('signaling server', () => {
  it('the first client joins as initiator', async () => {
    const a = await newClient();
    const joined = waitFor(a, 'joined');
    a.emit('join', { roomId: ROOM, name: 'Alice' });

    expect(await joined).toEqual({ roomId: ROOM, isInitiator: true });
  });

  it('when B joins, A gets peer-joined and B learns who is there', async () => {
    const a = await newClient();
    const aJoined = waitFor(a, 'joined');
    a.emit('join', { roomId: ROOM, name: 'Alice' });
    await aJoined;

    const b = await newClient();
    const aSeesPeer = waitFor(a, 'peer-joined');
    const bJoined = waitFor(b, 'joined');
    b.emit('join', { roomId: ROOM, name: 'Bob' });

    expect(await aSeesPeer).toEqual({ name: 'Bob' });
    expect(await bJoined).toEqual({ roomId: ROOM, isInitiator: false, peerName: 'Alice' });
  });

  it('relays a signal from A to B unchanged (and not back to A)', async () => {
    const { a, b } = await joinPair();
    const offer: SignalPayload = { description: { type: 'offer', sdp: 'v=0\r\no=- 123 2 IN IP4 127.0.0.1\r\n' } };
    const candidate: SignalPayload = {
      candidate: { candidate: 'candidate:1 1 udp 2122260223 192.168.1.5 54321 typ host', sdpMid: '0', sdpMLineIndex: 0 },
    };

    const bGetsOffer = waitFor(b, 'signal');
    const aEcho = staysSilent(a, 'signal');
    a.emit('signal', offer);
    expect(await bGetsOffer).toEqual(offer);
    expect(await aEcho).toBe(true);

    const bGetsCandidate = waitFor(b, 'signal');
    a.emit('signal', candidate);
    expect(await bGetsCandidate).toEqual(candidate);
  });

  it('a third client gets room-full', async () => {
    const { a, b } = await joinPair();
    const c = await newClient();
    const full = waitFor(c, 'room-full');
    const aSilent = staysSilent(a, 'peer-joined');
    const bSilent = staysSilent(b, 'peer-joined');
    c.emit('join', { roomId: ROOM, name: 'Carol' });

    expect(await full).toEqual({ roomId: ROOM });
    expect(await aSilent).toBe(true);
    expect(await bSilent).toBe(true);
  });

  it('when B disconnects, A gets peer-left and the room has space again', async () => {
    const { a, b } = await joinPair();
    const left = waitFor(a, 'peer-left');
    b.disconnect(); // like closing the tab: no `leave` is sent
    await left;

    const c = await newClient();
    const cJoined = waitFor(c, 'joined');
    const aSeesPeer = waitFor(a, 'peer-joined');
    c.emit('join', { roomId: ROOM, name: 'Carol' });

    // A is still waiting, so A will make the offer again; Carol is second.
    expect(await cJoined).toEqual({ roomId: ROOM, isInitiator: false, peerName: 'Alice' });
    expect(await aSeesPeer).toEqual({ name: 'Carol' });
  });

  it('an explicit leave also sends peer-left', async () => {
    const { a, b } = await joinPair();
    const left = waitFor(a, 'peer-left');
    b.emit('leave');
    await expect(left).resolves.toBeUndefined();
  });

  it('ignores an invalid join', async () => {
    const a = await newClient();
    const noJoined = staysSilent(a, 'joined');
    const noFull = staysSilent(a, 'room-full');
    a.emit('join', { roomId: 'NOT VALID!', name: 'Alice' });

    expect(await noJoined).toBe(true);
    expect(await noFull).toBe(true);
  });

  it('does not relay signals from a client that is not in a room', async () => {
    const { b } = await joinPair();
    const outsider = await newClient();
    const bSilent = staysSilent(b, 'signal');
    outsider.emit('signal', { description: { type: 'offer', sdp: 'x' } });

    expect(await bSilent).toBe(true);
  });
});
