import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { DataMessage } from '../models/data-message';
import { FakeChannel } from '../testing/fake-channel';
import { DataChannelService } from './data-channel.service';
import { PeerConnectionService } from './peer-connection.service';

describe('DataChannelService', () => {
  let data: DataChannelService;
  let dataChannel: ReturnType<typeof signal<RTCDataChannel | null>>;
  let received: DataMessage[];
  let changes: (RTCDataChannel | null)[];

  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    dataChannel = signal<RTCDataChannel | null>(null);
    TestBed.configureTestingModule({
      providers: [{ provide: PeerConnectionService, useValue: { dataChannel } }],
    });
    data = TestBed.inject(DataChannelService);
    received = [];
    changes = [];
    data.received$.subscribe((m) => received.push(m));
    data.changed$.subscribe((c) => changes.push(c));
  });

  afterEach(() => vi.restoreAllMocks());

  function connect(channel = new FakeChannel()): FakeChannel {
    dataChannel.set(channel as unknown as RTCDataChannel);
    TestBed.tick();
    return channel;
  }

  const typing = { type: 'typing', typing: true } as const;

  it('follows the open / close of the call’s channel', () => {
    const channel = connect();
    expect(changes).toEqual([channel]);
    expect(data.open()).toBe(false);

    channel.open();
    expect(data.open()).toBe(true);

    channel.close();
    expect(data.open()).toBe(false);
  });

  it('handles a channel that is already open when it arrives (answerer side)', () => {
    const channel = new FakeChannel();
    channel.readyState = 'open';
    connect(channel);
    expect(data.open()).toBe(true);
  });

  it('post() sends JSON, only while open', () => {
    const channel = connect();
    expect(data.post(typing)).toBe(false);
    expect(channel.send).not.toHaveBeenCalled();

    channel.open();
    expect(data.post(typing)).toBe(true);
    expect(channel.sent()).toEqual([typing]);
  });

  it('post() reports a failed send', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const channel = connect();
    channel.open();
    channel.send.mockImplementation(() => {
      throw new Error('closing');
    });
    expect(data.post(typing)).toBe(false);
  });

  it('passes on valid messages and drops invalid ones', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const channel = connect();
    channel.open();

    channel.receive('not json');
    channel.receive(JSON.stringify({ type: 'chat', text: '<b>no id</b>' }));
    channel.receive(JSON.stringify(typing));

    expect(received).toEqual([typing]);
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('a new channel replaces the old one, which is no longer listened to', () => {
    const first = connect();
    first.open();
    const second = connect();

    expect(changes).toEqual([first, second]);
    expect(data.open()).toBe(false);
    first.receive(JSON.stringify(typing));
    expect(received).toEqual([]);

    dataChannel.set(null);
    TestBed.tick();
    expect(changes.at(-1)).toBeNull();
  });
});
