import { TestBed } from '@angular/core/testing';
import { MediaService } from './media.service';
import { PeerConnectionService } from './peer-connection.service';
import { BATTERY_SAVER_STORAGE_KEY, SAVER_SEND_LIMITS } from '../utils/video-quality.util';

interface FakeTrack {
  kind: 'audio' | 'video';
  enabled: boolean;
  stop: ReturnType<typeof vi.fn>;
  applyConstraints: ReturnType<typeof vi.fn>;
  contentHint?: string;
  onended?: (() => void) | null;
}

function fakeStream(kinds: FakeTrack['kind'][] = ['audio', 'video']) {
  const tracks: FakeTrack[] = kinds.map((kind) => ({ kind, enabled: true, stop: vi.fn(), applyConstraints: vi.fn(async () => undefined) }));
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

/** jsdom has no MediaStream: a tiny stand-in holding its tracks. */
class FakeMediaStream {
  constructor(private readonly tracks: FakeTrack[]) {}
  getTracks = () => this.tracks;
  getAudioTracks = () => this.tracks.filter((t) => t.kind === 'audio');
  getVideoTracks = () => this.tracks.filter((t) => t.kind === 'video');
}

describe('MediaService', () => {
  let getUserMedia: ReturnType<typeof vi.fn>;
  let enumerateDevices: ReturnType<typeof vi.fn>;
  let getDisplayMedia: ReturnType<typeof vi.fn> | undefined;
  let peer: { replaceVideoTrack: ReturnType<typeof vi.fn>; setSendLimits: ReturnType<typeof vi.fn> };

  function setup(): MediaService {
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia, enumerateDevices, getDisplayMedia } });
    vi.stubGlobal('MediaStream', FakeMediaStream);
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    TestBed.configureTestingModule({ providers: [{ provide: PeerConnectionService, useValue: peer }] });
    return TestBed.inject(MediaService);
  }

  const cameras = (n: number) => Array.from({ length: n }, () => ({ kind: 'videoinput' }));

  beforeEach(() => {
    getUserMedia = vi.fn(async () => fakeStream().stream);
    enumerateDevices = vi.fn(async () => cameras(1));
    getDisplayMedia = undefined;
    peer = { replaceVideoTrack: vi.fn(async () => true), setSendLimits: vi.fn(async () => undefined) };
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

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

  describe('flip()', () => {
    /** Starts with the selfie camera, then serves `next` as the "other" camera. */
    async function started(next: () => Promise<MediaStream>) {
      const first = fakeStream();
      getUserMedia = vi.fn().mockResolvedValueOnce(first.stream).mockImplementation(next);
      const media = setup();
      await media.start();
      return { media, first };
    }

    it('detects whether there is more than one camera', async () => {
      enumerateDevices = vi.fn(async () => [...cameras(2), { kind: 'audioinput' }]);
      const media = setup();
      await media.start();
      await vi.waitFor(() => expect(media.hasMultipleCameras()).toBe(true));
    });

    it('stops the old camera first, opens the other one, and swaps it into the call', async () => {
      const back = fakeStream(['video']);
      const { media, first } = await started(async () => {
        // Phones can't open two cameras: the old one must already be stopped here.
        expect(first.tracks.find((t) => t.kind === 'video')!.stop).toHaveBeenCalled();
        return back.stream;
      });
      const mic = first.tracks.find((t) => t.kind === 'audio')!;

      expect(await media.flip()).toBe(true);

      expect(getUserMedia).toHaveBeenLastCalledWith({
        video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false, // the mic keeps running
      });
      expect(media.facingMode()).toBe('environment');
      expect(media.localStream()!.getTracks()).toEqual([mic, back.tracks[0]]);
      expect(mic.stop).not.toHaveBeenCalled();
      expect(peer.replaceVideoTrack).toHaveBeenCalledWith(back.tracks[0]);
      expect(media.switching()).toBe(false);
    });

    it('a camera that was turned off stays off after flipping', async () => {
      const back = fakeStream(['video']);
      const { media } = await started(async () => back.stream);
      media.toggleCamera();

      await media.flip();
      expect(back.tracks[0].enabled).toBe(false);
    });

    it('if the other camera fails, goes back to the previous one', async () => {
      const again = fakeStream(['video']);
      const { media } = await started(async () => again.stream);
      getUserMedia.mockRejectedValueOnce(domError('NotReadableError'));

      expect(await media.flip()).toBe(false);

      expect(media.facingMode()).toBe('user');
      expect(getUserMedia.mock.calls.at(-1)![0].video.facingMode).toBe('user');
      expect(peer.replaceVideoTrack).toHaveBeenCalledWith(again.tracks[0]);
    });

    it('ignores a second tap while switching', async () => {
      let resolve!: (s: MediaStream) => void;
      const { media } = await started(() => new Promise((r) => (resolve = r)));

      const first = media.flip();
      expect(media.switching()).toBe(true);
      expect(await media.flip()).toBe(false);
      resolve(fakeStream(['video']).stream);
      expect(await first).toBe(true);
    });

    it('a camera that opens after hang-up is released at once', async () => {
      let resolve!: (s: MediaStream) => void;
      const { media } = await started(() => new Promise((r) => (resolve = r)));
      const late = fakeStream(['video']);

      const flipping = media.flip();
      media.stopAll();
      resolve(late.stream);

      expect(await flipping).toBe(false);
      expect(late.tracks[0].stop).toHaveBeenCalled();
      expect(media.localStream()).toBeNull();
      expect(peer.replaceVideoTrack).not.toHaveBeenCalled();
    });

    it('does nothing without a stream', async () => {
      const media = setup();
      expect(await media.flip()).toBe(false);
      expect(getUserMedia).not.toHaveBeenCalled();
    });
  });

  describe('screen share', () => {
    async function inCall() {
      const camera = fakeStream();
      const screen = fakeStream(['video']);
      getUserMedia = vi.fn(async () => camera.stream);
      getDisplayMedia = vi.fn(async () => screen.stream);
      const media = setup();
      await media.start();
      return { media, camera, screen, cameraTrack: camera.tracks.find((t) => t.kind === 'video')! };
    }

    it('is unavailable without getDisplayMedia', async () => {
      const media = setup();
      expect(media.canScreenShare).toBe(false);
      expect(await media.startScreenShare()).toBe(false);
    });

    it('sends the screen instead of the camera, tuned for text', async () => {
      const { media, screen, cameraTrack } = await inCall();

      expect(await media.startScreenShare()).toBe(true);

      expect(getDisplayMedia).toHaveBeenCalledWith({ video: true });
      expect(media.sharing()).toBe(true);
      expect(screen.tracks[0].contentHint).toBe('detail');
      expect(peer.replaceVideoTrack).toHaveBeenCalledWith(screen.tracks[0]);
      expect(cameraTrack.stop).not.toHaveBeenCalled(); // camera kept for an instant switch back
    });

    it('stopScreenShare() stops the screen and puts the camera back', async () => {
      const { media, screen, cameraTrack } = await inCall();
      await media.startScreenShare();

      await media.stopScreenShare();

      expect(screen.tracks[0].stop).toHaveBeenCalled();
      expect(media.sharing()).toBe(false);
      expect(peer.replaceVideoTrack).toHaveBeenLastCalledWith(cameraTrack);
    });

    it('the browser’s own "Stop sharing" button also switches back to the camera', async () => {
      const { media, screen, cameraTrack } = await inCall();
      await media.startScreenShare();

      screen.tracks[0].onended!();

      await vi.waitFor(() => expect(peer.replaceVideoTrack).toHaveBeenLastCalledWith(cameraTrack));
      expect(media.sharing()).toBe(false);
    });

    it('cancelling the picker is not an error', async () => {
      const { media } = await inCall();
      getDisplayMedia!.mockRejectedValueOnce(domError('NotAllowedError'));

      expect(await media.startScreenShare()).toBe(false);
      expect(media.sharing()).toBe(false);
      expect(media.error()).toBeNull();
      expect(peer.replaceVideoTrack).not.toHaveBeenCalled();
    });

    it('flip is refused while sharing', async () => {
      const { media } = await inCall();
      await media.startScreenShare();
      getUserMedia.mockClear();

      expect(await media.flip()).toBe(false);
      expect(getUserMedia).not.toHaveBeenCalled();
    });

    it('stopAll() (hang up) also stops the screen', async () => {
      const { media, screen } = await inCall();
      await media.startScreenShare();

      media.stopAll();

      expect(screen.tracks[0].stop).toHaveBeenCalled();
      expect(media.sharing()).toBe(false);
    });
  });

  describe('battery saver', () => {
    const SAVER_VIDEO = {
      width: { ideal: 640 },
      height: { ideal: 360 },
      frameRate: { ideal: 20, max: 20 },
    };

    it('is off by default and changes nothing', async () => {
      const media = setup();
      expect(media.batterySaver()).toBe(false);
      expect(peer.setSendLimits).not.toHaveBeenCalled();
    });

    it('during a call: re-tunes the open camera (same camera) and caps the sender', async () => {
      const camera = fakeStream();
      getUserMedia = vi.fn(async () => camera.stream);
      const media = setup();
      await media.start();
      const video = camera.tracks.find((t) => t.kind === 'video')!;

      await media.setBatterySaver(true);

      expect(video.applyConstraints).toHaveBeenCalledWith(SAVER_VIDEO); // no facingMode: never switches camera
      expect(video.stop).not.toHaveBeenCalled();
      expect(peer.setSendLimits).toHaveBeenLastCalledWith(SAVER_SEND_LIMITS);
      expect(localStorage.getItem(BATTERY_SAVER_STORAGE_KEY)).toBe('on');

      await media.toggleBatterySaver();

      expect(video.applyConstraints).toHaveBeenLastCalledWith({ width: { ideal: 1280 }, height: { ideal: 720 } });
      expect(peer.setSendLimits).toHaveBeenLastCalledWith(null);
      expect(localStorage.getItem(BATTERY_SAVER_STORAGE_KEY)).toBe('off');
    });

    it('keeps going when the camera refuses the new constraints', async () => {
      const camera = fakeStream();
      camera.tracks.find((t) => t.kind === 'video')!.applyConstraints.mockRejectedValue(domError('OverconstrainedError'));
      getUserMedia = vi.fn(async () => camera.stream);
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const media = setup();
      await media.start();

      await expect(media.setBatterySaver(true)).resolves.toBeUndefined();
      expect(media.batterySaver()).toBe(true);
      expect(peer.setSendLimits).toHaveBeenLastCalledWith(SAVER_SEND_LIMITS);
      warn.mockRestore();
    });

    it('a saved choice applies from the start: lighter camera and capped sender', async () => {
      localStorage.setItem(BATTERY_SAVER_STORAGE_KEY, 'on');
      const media = setup();

      expect(media.batterySaver()).toBe(true);
      expect(peer.setSendLimits).toHaveBeenCalledWith(SAVER_SEND_LIMITS);

      await media.start();
      expect(getUserMedia).toHaveBeenCalledWith({
        video: { facingMode: 'user', ...SAVER_VIDEO },
        audio: { echoCancellation: true, noiseSuppression: true },
      });
    });
  });
});
