import { TestBed } from '@angular/core/testing';
import { CameraService, mapCameraError } from './camera.service';

interface FakeTrack {
  kind: string;
  stop: ReturnType<typeof vi.fn>;
}

function fakeStream(kinds: string[] = ['video', 'audio']) {
  const tracks: FakeTrack[] = kinds.map((kind) => ({ kind, stop: vi.fn() }));
  const stream = {
    getTracks: () => tracks,
    getVideoTracks: () => tracks.filter((t) => t.kind === 'video'),
    getAudioTracks: () => tracks.filter((t) => t.kind === 'audio'),
  } as unknown as MediaStream;
  return { stream, tracks };
}

function domError(name: string): Error {
  const err = new Error(name);
  err.name = name;
  return err;
}

class FakeMediaRecorder {
  static isTypeSupported = vi.fn((t: string) => t === 'video/webm');
  state: RecordingState = 'inactive';
  mimeType: string;
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: ((e: Event) => void) | null = null;
  constructor(
    public stream: MediaStream,
    options?: { mimeType?: string },
  ) {
    this.mimeType = options?.mimeType ?? '';
  }
  start = vi.fn(() => {
    this.state = 'recording';
  });
  stop = vi.fn(() => {
    this.state = 'inactive';
    this.ondataavailable?.({ data: new Blob(['abc'], { type: this.mimeType }) });
    this.onstop?.();
  });
}

describe('CameraService', () => {
  let getUserMedia: ReturnType<typeof vi.fn>;
  let enumerateDevices: ReturnType<typeof vi.fn>;

  function setup(): CameraService {
    vi.stubGlobal('navigator', {
      mediaDevices: { getUserMedia, enumerateDevices },
      permissions: undefined,
    });
    vi.stubGlobal('MediaRecorder', FakeMediaRecorder);
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    TestBed.configureTestingModule({});
    return TestBed.inject(CameraService);
  }

  beforeEach(() => {
    getUserMedia = vi.fn(async () => fakeStream().stream);
    enumerateDevices = vi.fn(async () => [
      { kind: 'videoinput', deviceId: 'front' },
      { kind: 'videoinput', deviceId: 'back' },
      { kind: 'audioinput', deviceId: 'mic' },
    ]);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  describe('mapCameraError', () => {
    it.each([
      ['NotAllowedError', 'permission-denied'],
      ['NotFoundError', 'no-camera'],
      ['OverconstrainedError', 'no-camera'],
      ['NotReadableError', 'unknown'],
      ['TypeError', 'unknown'],
    ])('maps %s to %s', (name, expected) => {
      expect(mapCameraError(domError(name))).toBe(expected);
    });

    it('maps non-errors to unknown', () => {
      expect(mapCameraError(undefined)).toBe('unknown');
    });
  });

  it('start() sets the stream and grants permission', async () => {
    const service = setup();
    expect(await service.start()).toBe(true);
    expect(service.stream()).not.toBeNull();
    expect(service.permission()).toBe('granted');
    expect(service.error()).toBeNull();
    expect(getUserMedia).toHaveBeenCalledWith(expect.objectContaining({ audio: true }));
  });

  it('start() retries without audio when audio fails', async () => {
    getUserMedia = vi
      .fn()
      .mockRejectedValueOnce(domError('NotFoundError'))
      .mockResolvedValueOnce(fakeStream(['video']).stream);
    const service = setup();

    expect(await service.start()).toBe(true);
    expect(getUserMedia).toHaveBeenCalledTimes(2);
    expect(getUserMedia.mock.calls[1][0]).toEqual(expect.objectContaining({ audio: false }));
    expect(service.hasAudio()).toBe(false);
  });

  it('start() maps NotAllowedError to permission-denied', async () => {
    getUserMedia = vi.fn(async () => {
      throw domError('NotAllowedError');
    });
    const service = setup();

    expect(await service.start()).toBe(false);
    expect(service.error()).toBe('permission-denied');
    expect(service.permission()).toBe('denied');
    expect(service.stream()).toBeNull();
  });

  it('start() maps OverconstrainedError to no-camera', async () => {
    getUserMedia = vi.fn(async () => {
      throw domError('OverconstrainedError');
    });
    const service = setup();

    await service.start();
    expect(service.error()).toBe('no-camera');
  });

  it('start() reports unsupported when mediaDevices is missing', async () => {
    const service = setup();
    vi.stubGlobal('navigator', {});

    expect(await service.start()).toBe(false);
    expect(service.error()).toBe('unsupported');
    expect(service.permission()).toBe('unsupported');
  });

  it('start() reports insecure-context outside HTTPS/localhost', async () => {
    const service = setup();
    Object.defineProperty(window, 'isSecureContext', { value: false, configurable: true });

    expect(await service.start()).toBe(false);
    expect(service.error()).toBe('insecure-context');
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it('stop() stops all tracks and clears the stream', async () => {
    const { stream, tracks } = fakeStream(['video', 'audio']);
    getUserMedia = vi.fn(async () => stream);
    const service = setup();
    await service.start();

    service.stop();

    expect(tracks.every((t) => t.stop.mock.calls.length === 1)).toBe(true);
    expect(service.stream()).toBeNull();
  });

  it('flip() toggles facingMode and restarts the stream', async () => {
    const service = setup();
    await service.start();
    const first = service.stream();
    expect(service.facingMode()).toBe('environment');

    expect(await service.flip()).toBe(true);
    expect(service.facingMode()).toBe('user');
    expect(service.stream()).not.toBe(first);
    expect(getUserMedia.mock.calls.at(-1)?.[0].video.facingMode).toEqual({ ideal: 'user' });

    await service.flip();
    expect(service.facingMode()).toBe('environment');
  });

  it('flip() does nothing when only one camera exists', async () => {
    enumerateDevices = vi.fn(async () => [{ kind: 'videoinput', deviceId: 'only' }]);
    const service = setup();
    await service.start();

    expect(await service.flip()).toBe(false);
    expect(service.facingMode()).toBe('environment');
  });

  it('records video and returns blob, duration and mime type', async () => {
    const service = setup();
    await service.start();
    vi.useFakeTimers();

    service.startRecording();
    expect(service.isRecording()).toBe(true);
    vi.advanceTimersByTime(2000);
    expect(service.recordingSeconds()).toBe(2);

    const result = await service.stopRecording();
    expect(service.isRecording()).toBe(false);
    expect(result.mimeType).toBe('video/webm');
    expect(result.blob.size).toBeGreaterThan(0);
    expect(result.duration).toBeGreaterThanOrEqual(0);
  });
});
