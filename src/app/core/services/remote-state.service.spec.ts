import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FakeChannel } from '../testing/fake-channel';
import { MediaService } from './media.service';
import { PeerConnectionService } from './peer-connection.service';
import { RecorderService } from './recorder.service';
import { RemoteStateService } from './remote-state.service';

class FakeMedia {
  micEnabled = signal(true);
  camEnabled = signal(true);
  hasAudio = computed(() => true);
  hasVideo = computed(() => true);
  screenStream = signal<MediaStream | null>(null);
  sharing = computed(() => this.screenStream() !== null);
}

const theirs = { mic: false, cam: true, screen: false, recording: true };

describe('RemoteStateService', () => {
  let remote: RemoteStateService;
  let media: FakeMedia;
  let recording: ReturnType<typeof signal<boolean>>;
  let dataChannel: ReturnType<typeof signal<RTCDataChannel | null>>;

  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    media = new FakeMedia();
    recording = signal(false);
    dataChannel = signal<RTCDataChannel | null>(null);
    TestBed.configureTestingModule({
      providers: [
        { provide: MediaService, useValue: media },
        { provide: RecorderService, useValue: { recording } },
        { provide: PeerConnectionService, useValue: { dataChannel } },
      ],
    });
    remote = TestBed.inject(RemoteStateService);
  });

  afterEach(() => vi.restoreAllMocks());

  function connect(channel = new FakeChannel()): FakeChannel {
    dataChannel.set(channel as unknown as RTCDataChannel);
    TestBed.tick();
    return channel;
  }

  it('sends our full state when the channel opens, and on every change', () => {
    const channel = connect();
    expect(channel.send).not.toHaveBeenCalled(); // not open yet

    channel.open();
    TestBed.tick();
    expect(channel.sent()).toEqual([{ type: 'state', mic: true, cam: true, screen: false, recording: false }]);

    media.micEnabled.set(false);
    TestBed.tick();
    expect(channel.sent().at(-1)).toEqual({ type: 'state', mic: false, cam: true, screen: false, recording: false });

    media.screenStream.set({} as MediaStream);
    TestBed.tick();
    expect(channel.sent().at(-1)).toMatchObject({ screen: true });

    recording.set(true);
    TestBed.tick();
    expect(channel.sent().at(-1)).toMatchObject({ recording: true });
  });

  it('sends right away on a channel that is already open (answerer side)', () => {
    const channel = new FakeChannel();
    channel.readyState = 'open';
    connect(channel);
    expect(channel.sent()).toEqual([{ type: 'state', mic: true, cam: true, screen: false, recording: false }]);
  });

  it('keeps what the other person last told us, and ignores other messages', () => {
    const channel = connect();
    channel.open();
    expect(remote.state()).toBeNull();

    channel.receive(JSON.stringify({ type: 'state', ...theirs }));
    channel.receive(JSON.stringify({ type: 'typing', typing: true }));
    expect(remote.state()).toEqual(theirs);
  });

  it('forgets it on a new channel, when the call ends, and on reset()', () => {
    const first = connect();
    first.receive(JSON.stringify({ type: 'state', ...theirs }));
    connect();
    expect(remote.state()).toBeNull();

    const channel = connect();
    channel.receive(JSON.stringify({ type: 'state', ...theirs }));
    dataChannel.set(null);
    TestBed.tick();
    expect(remote.state()).toBeNull();

    connect().receive(JSON.stringify({ type: 'state', ...theirs }));
    remote.reset();
    expect(remote.state()).toBeNull();
  });
});
