import { TestBed } from '@angular/core/testing';
import { MediaService } from './media.service';

interface FakeTrack {
  kind: 'audio' | 'video';
  enabled: boolean;
  stop: ReturnType<typeof vi.fn>;
}

function fakeStream(kinds: FakeTrack['kind'][] = ['audio', 'video']) {
  const tracks: FakeTrack[] = kinds.map((kind) => ({ kind, enabled: true, stop: vi.fn() }));
  const stream = {
    getTracks: () => tracks,
    getAudioTracks: () => tracks.filter((t) => t.kind === 'audio'),
    getVideoTracks: () => tracks.filter((t) => t.kind === 'video'),
  } as unknown as MediaStream;
  return { stream, tracks };
}

function domError(name: string): Error {
  const err = new Error(name);
  err.name = name;
  return err;
}

describe('MediaService', () => {
  let getUserMedia: ReturnType<typeof vi.fn>;

  function setup(): MediaService {
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    TestBed.configureTestingModule({});
    return TestBed.inject(MediaService);
  }

  beforeEach(() => {
    getUserMedia = vi.fn(async () => fakeStream().stream);
  });

  afterEach(() => vi.unstubAllGlobals());

  it('start() asks for the call constraints from the spec', async () => {
    const media = setup();

    expect(await media.start()).toBe(true);
    expect(getUserMedia).toHaveBeenCalledWith({
      video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: { echoCancellation: true, noiseSuppression: true },
    });
    expect(media.localStream()).not.toBeNull();
    expect(media.error()).toBeNull();
    expect(media.starting()).toBe(false);
  });

  it('toggleMic() flips audio track.enabled (without stopping it)', async () => {
    const { stream, tracks } = fakeStream();
    getUserMedia = vi.fn(async () => stream);
    const media = setup();
    await media.start();
    const audio = tracks.find((t) => t.kind === 'audio')!;

    media.toggleMic();
    expect(media.micEnabled()).toBe(false);
    expect(audio.enabled).toBe(false);
    expect(audio.stop).not.toHaveBeenCalled();

    media.toggleMic();
    expect(media.micEnabled()).toBe(true);
    expect(audio.enabled).toBe(true);
  });

  it('toggleCamera() flips video track.enabled only', async () => {
    const { stream, tracks } = fakeStream();
    getUserMedia = vi.fn(async () => stream);
    const media = setup();
    await media.start();

    media.toggleCamera();
    expect(media.camEnabled()).toBe(false);
    expect(tracks.find((t) => t.kind === 'video')!.enabled).toBe(false);
    expect(tracks.find((t) => t.kind === 'audio')!.enabled).toBe(true);
  });

  it('a restart keeps the user muted', async () => {
    const media = setup();
    media.toggleMic(); // muted before the stream even exists
    const { stream, tracks } = fakeStream();
    getUserMedia = vi.fn(async () => stream);
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });

    await media.start();
    expect(tracks.find((t) => t.kind === 'audio')!.enabled).toBe(false);
    expect(tracks.find((t) => t.kind === 'video')!.enabled).toBe(true);
  });

  it('stopAll() stops every track and clears the stream', async () => {
    const { stream, tracks } = fakeStream();
    getUserMedia = vi.fn(async () => stream);
    const media = setup();
    await media.start();

    media.stopAll();
    expect(tracks.every((t) => t.stop.mock.calls.length === 1)).toBe(true);
    expect(media.localStream()).toBeNull();
  });

  it('a stream that arrives after stopAll() is released immediately', async () => {
    const { stream, tracks } = fakeStream();
    let resolve!: (s: MediaStream) => void;
    getUserMedia = vi.fn(() => new Promise<MediaStream>((r) => (resolve = r)));
    const media = setup();

    const starting = media.start();
    media.stopAll(); // e.g. the user left the lobby while the prompt was open
    resolve(stream);

    expect(await starting).toBe(false);
    expect(media.localStream()).toBeNull();
    expect(tracks.every((t) => t.stop.mock.calls.length === 1)).toBe(true);
  });

  it('falls back to video only when audio is unavailable', async () => {
    getUserMedia = vi
      .fn()
      .mockRejectedValueOnce(domError('NotFoundError'))
      .mockResolvedValueOnce(fakeStream(['video']).stream);
    const media = setup();

    expect(await media.start()).toBe(true);
    expect(getUserMedia.mock.calls[1][0]).toEqual(expect.objectContaining({ audio: false }));
    expect(media.hasAudio()).toBe(false);
    expect(media.hasVideo()).toBe(true);
  });

  it.each([
    ['NotAllowedError', 'permission-denied'],
    ['NotFoundError', 'no-camera'],
    ['NotReadableError', 'unknown'],
  ])('maps %s to %s', async (name, expected) => {
    getUserMedia = vi.fn(async () => {
      throw domError(name);
    });
    const media = setup();

    expect(await media.start()).toBe(false);
    expect(media.error()).toBe(expected);
    expect(media.localStream()).toBeNull();
  });

  it('reports insecure-context without calling getUserMedia', async () => {
    const media = setup();
    Object.defineProperty(window, 'isSecureContext', { value: false, configurable: true });

    expect(await media.start()).toBe(false);
    expect(media.error()).toBe('insecure-context');
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it('reports unsupported when mediaDevices is missing', async () => {
    const media = setup();
    vi.stubGlobal('navigator', {});

    expect(await media.start()).toBe(false);
    expect(media.error()).toBe('unsupported');
  });
});
