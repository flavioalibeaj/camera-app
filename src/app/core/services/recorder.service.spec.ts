import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MediaService } from './media.service';
import { MediaStorageService } from './media-storage.service';
import { PeerConnectionService } from './peer-connection.service';
import { MAX_RECORDING_SIDE, RecorderService, recordingSize } from './recorder.service';

let trackIds = 0;
function track(kind: 'audio' | 'video') {
  return { id: `${kind}-${++trackIds}`, kind, stop: vi.fn() } as unknown as MediaStreamTrack;
}

class FakeMediaStream {
  constructor(private readonly tracks: MediaStreamTrack[] = []) {}
  getTracks = () => this.tracks;
  getAudioTracks = () => this.tracks.filter((t) => t.kind === 'audio');
  getVideoTracks = () => this.tracks.filter((t) => t.kind === 'video');
}

class FakeMediaRecorder {
  static instances: FakeMediaRecorder[] = [];
  static isTypeSupported = (t: string) => t === 'video/webm';
  state: RecordingState = 'inactive';
  mimeType: string;
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  /** What `stop()` hands over as the last chunk. */
  lastChunk = new Blob(['video-bytes']);
  constructor(
    public stream: FakeMediaStream,
    options?: { mimeType?: string },
  ) {
    this.mimeType = options?.mimeType ?? '';
    FakeMediaRecorder.instances.push(this);
  }
  start = vi.fn(() => (this.state = 'recording'));
  stop = vi.fn(() => {
    this.state = 'inactive';
    this.ondataavailable?.({ data: this.lastChunk });
    this.onstop?.();
  });
}

class FakeAudioContext {
  static instances: FakeAudioContext[] = [];
  readonly sources: { stream: FakeMediaStream; connect: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }[] = [];
  readonly destination = { stream: new FakeMediaStream([track('audio')]) };
  constructor() {
    FakeAudioContext.instances.push(this);
  }
  createMediaStreamDestination = () => this.destination;
  createMediaStreamSource = (stream: FakeMediaStream) => {
    const source = { stream, connect: vi.fn(), disconnect: vi.fn() };
    this.sources.push(source);
    return source;
  };
  resume = vi.fn(async () => undefined);
  close = vi.fn(async () => undefined);
}

describe('RecorderService', () => {
  let remoteStream: ReturnType<typeof signal<MediaStream | null>>;
  let media: {
    localStream: ReturnType<typeof signal<MediaStream | null>>;
    screenStream: ReturnType<typeof signal<MediaStream | null>>;
    camEnabled: ReturnType<typeof signal<boolean>>;
    sharing: ReturnType<typeof computed<boolean>>;
  };
  let save: ReturnType<typeof vi.fn>;
  let ctx: { fillStyle: string; fillRect: ReturnType<typeof vi.fn>; drawImage: ReturnType<typeof vi.fn> };
  let remoteAudio: MediaStreamTrack;
  let micTrack: MediaStreamTrack;

  function setup(): RecorderService {
    TestBed.configureTestingModule({
      providers: [
        { provide: PeerConnectionService, useValue: { remoteStream } },
        { provide: MediaService, useValue: media },
        { provide: MediaStorageService, useValue: { save } },
      ],
    });
    const service = TestBed.inject(RecorderService);
    TestBed.tick();
    return service;
  }

  beforeEach(() => {
    FakeMediaRecorder.instances = [];
    FakeAudioContext.instances = [];
    vi.stubGlobal('MediaStream', FakeMediaStream);
    vi.stubGlobal('MediaRecorder', FakeMediaRecorder);
    vi.stubGlobal('AudioContext', FakeAudioContext);
    vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
    vi.stubGlobal('cancelAnimationFrame', vi.fn());

    // jsdom has no video decoding or canvas: pretend every video has a 1280×720 frame.
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'readyState', 'get').mockReturnValue(4);
    vi.spyOn(HTMLVideoElement.prototype, 'videoWidth', 'get').mockReturnValue(1280);
    vi.spyOn(HTMLVideoElement.prototype, 'videoHeight', 'get').mockReturnValue(720);
    ctx = { fillStyle: '', fillRect: vi.fn(), drawImage: vi.fn() };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (cb, type) {
      cb(new Blob(['jpeg'], { type }));
    });
    Object.defineProperty(HTMLCanvasElement.prototype, 'captureStream', {
      configurable: true,
      value: () => new FakeMediaStream([track('video')]),
    });

    remoteAudio = track('audio');
    micTrack = track('audio');
    remoteStream = signal<MediaStream | null>(new FakeMediaStream([remoteAudio, track('video')]) as never);
    const screenStream = signal<MediaStream | null>(null);
    media = {
      localStream: signal<MediaStream | null>(new FakeMediaStream([micTrack, track('video')]) as never),
      screenStream,
      camEnabled: signal(true),
      sharing: computed(() => screenStream() !== null),
    };
    save = vi.fn(async (blob: Blob, type: string, meta: object) => ({ id: 'item-1', type, blob, ...meta }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
    delete (HTMLCanvasElement.prototype as Partial<HTMLCanvasElement>).captureStream;
  });

  it('is supported only with MediaRecorder and canvas.captureStream', () => {
    expect(setup().supported).toBe(true);

    TestBed.resetTestingModule();
    vi.stubGlobal('MediaRecorder', undefined);
    expect(setup().supported).toBe(false);
  });

  it('a snapshot draws both videos and saves a JPEG photo at full size', async () => {
    const item = await setup().takeSnapshot();

    expect(ctx.drawImage).toHaveBeenCalledTimes(2); // theirs + your inset
    expect(save).toHaveBeenCalledWith(expect.any(Blob), 'photo', { width: 1280, height: 720, mimeType: 'image/jpeg' });
    expect((save.mock.calls[0][0] as Blob).type).toBe('image/jpeg');
    expect(item.type).toBe('photo');
  });

  it('leaves your inset out of the picture when your camera is off', async () => {
    media.camEnabled.set(false);
    await setup().takeSnapshot();
    expect(ctx.drawImage).toHaveBeenCalledTimes(1);
  });

  it('records the canvas video plus ONE mixed audio track of both voices', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const service = setup();
    await service.start();

    expect(service.recording()).toBe(true);
    const recorder = FakeMediaRecorder.instances[0];
    expect(recorder.mimeType).toBe('video/webm');
    expect(recorder.start).toHaveBeenCalledWith(1000);
    expect(recorder.stream.getVideoTracks()).toHaveLength(1);
    expect(recorder.stream.getAudioTracks()).toHaveLength(1);

    // One WebAudio input per audio track, theirs and yours, into the destination.
    const audio = FakeAudioContext.instances[0];
    expect(audio.sources.map((s) => s.stream.getTracks()[0])).toEqual([remoteAudio, micTrack]);
    audio.sources.forEach((s) => expect(s.connect).toHaveBeenCalledWith(audio.destination));
    expect(ctx.drawImage).toHaveBeenCalled(); // first frame drawn
    expect(requestAnimationFrame).toHaveBeenCalled(); // and the loop scheduled

    vi.advanceTimersByTime(3000);
    expect(service.seconds()).toBe(3);
  });

  it('stop() saves the video with its duration and type, and cleans everything up', async () => {
    const service = setup();
    await service.start();
    const recorder = FakeMediaRecorder.instances[0];
    const audio = FakeAudioContext.instances[0];

    const item = await service.stop();

    expect(recorder.stop).toHaveBeenCalled();
    expect(save).toHaveBeenCalledWith(expect.any(Blob), 'video', { duration: expect.any(Number), mimeType: 'video/webm' });
    expect((save.mock.calls[0][0] as Blob).size).toBeGreaterThan(0);
    expect(item?.type).toBe('video');
    expect(service.recording()).toBe(false);
    expect(service.seconds()).toBe(0);
    expect(cancelAnimationFrame).toHaveBeenCalled();
    expect(audio.close).toHaveBeenCalled();
    recorder.stream.getTracks().forEach((t) => expect(t.stop).toHaveBeenCalled());
    // The call's own tracks are NOT ours to stop.
    expect(micTrack.stop).not.toHaveBeenCalled();
    expect(remoteAudio.stop).not.toHaveBeenCalled();
  });

  it('an empty recording is not saved', async () => {
    const service = setup();
    await service.start();
    FakeMediaRecorder.instances[0].lastChunk = new Blob([]);

    expect(await service.stop()).toBeNull();
    expect(save).not.toHaveBeenCalled();
  });

  it('stop() without a recording does nothing', async () => {
    expect(await setup().stop()).toBeNull();
  });

  it('picks up a new audio track mid-recording', async () => {
    const service = setup();
    await service.start();
    const newMic = track('audio');

    media.localStream.set(new FakeMediaStream([newMic, track('video')]) as never);
    TestBed.tick();

    const audio = FakeAudioContext.instances[0];
    expect(audio.sources.map((s) => s.stream.getTracks()[0])).toEqual([remoteAudio, micTrack, newMic]);
    expect(audio.sources[1].disconnect).toHaveBeenCalled(); // the old mic is gone
  });

  it('recordingSize caps the long side and keeps even numbers', () => {
    const video = (w: number, h: number) => ({ videoWidth: w, videoHeight: h }) as HTMLVideoElement;
    expect(recordingSize(video(1920, 1080))).toEqual({ width: MAX_RECORDING_SIDE, height: 720 });
    expect(recordingSize(video(641, 481))).toEqual({ width: 642, height: 482 });
    expect(recordingSize(null)).toEqual({ width: 1280, height: 720 });
  });
});
