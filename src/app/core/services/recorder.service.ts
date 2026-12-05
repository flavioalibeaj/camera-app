import { effect, inject, Injectable, signal, untracked } from '@angular/core';
import type { MediaItem } from '../models/media-item.model';
import { drawCallFrame, FrameSource } from '../utils/call-composite.util';
import { pickSupportedVideoMimeType } from '../utils/mime.util';
import { rtcLog } from '../utils/rtc-log';
import { MediaService } from './media.service';
import { MediaStorageService } from './media-storage.service';
import { PeerConnectionService } from './peer-connection.service';

/** Recordings are at most this many pixels on their long side (file size!). */
export const MAX_RECORDING_SIDE = 1280;
export const RECORDING_FPS = 30;
export const SNAPSHOT_QUALITY = 0.92;
/** How long to wait for a first video frame before drawing anyway. */
export const FRAME_WAIT_MS = 1500;
const FALLBACK_SIZE = { width: 1280, height: 720 };

interface Session {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  recorder: MediaRecorder;
  audio: AudioContext;
  destination: MediaStreamAudioDestinationNode;
  /** One WebAudio input per audio track (yours + theirs), by track id. */
  inputs: Map<string, MediaStreamAudioSourceNode>;
  chunks: Blob[];
  startedAt: number;
  raf: number;
  timer: ReturnType<typeof setInterval>;
}

/**
 * Snapshots and recordings of the CALL (their video + yours as an inset).
 *
 * A MediaRecorder records ONE stream, but a call is two videos and two voices.
 * So we build that one stream ourselves:
 * - video: draw both videos onto a <canvas> every frame, and
 *   `canvas.captureStream(30)` turns the canvas into a video track;
 * - audio: WebAudio mixes both audio tracks into a
 *   `MediaStreamAudioDestinationNode`, whose `.stream` has one audio track.
 *
 * The two videos play in hidden <video> elements owned by this service (not
 * the ones on screen). An effect keeps them on the current streams, so
 * flipping the camera or sharing the screen mid-recording just changes what
 * gets drawn: the recording carries on.
 */
@Injectable({ providedIn: 'root' })
export class RecorderService {
  private readonly peer = inject(PeerConnectionService);
  private readonly media = inject(MediaService);
  private readonly storage = inject(MediaStorageService);

  /** Recording needs MediaRecorder AND canvas.captureStream (missing in old Safari). */
  readonly supported =
    typeof MediaRecorder !== 'undefined' &&
    typeof HTMLCanvasElement !== 'undefined' &&
    typeof HTMLCanvasElement.prototype.captureStream === 'function';
  readonly recording = signal(false);
  /** Seconds since the recording started (the "REC 00:42" chip). */
  readonly seconds = signal(0);

  private remoteVideo: HTMLVideoElement | null = null;
  private localVideo: HTMLVideoElement | null = null;
  private session: Session | null = null;
  private starting = false;

  constructor() {
    effect(() => {
      const remote = this.peer.remoteStream();
      const local = this.localSource();
      untracked(() => {
        this.attach(remote, local);
        this.syncAudio();
      });
    });
  }

  /** Their video with yours in the corner, as a JPEG in the gallery. */
  async takeSnapshot(): Promise<MediaItem> {
    this.openSources();
    try {
      await this.waitForFrames();
      const remote = this.frame(this.remoteVideo);
      // Full resolution: the size of THEIR video (or yours, if theirs is missing).
      const size = remote ?? this.frame(this.localVideo) ?? FALLBACK_SIZE;
      const canvas = document.createElement('canvas');
      canvas.width = size.width;
      canvas.height = size.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D is not available');
      drawCallFrame(ctx, canvas.width, canvas.height, remote, this.localFrame());

      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', SNAPSHOT_QUALITY));
      if (!blob) throw new Error('Could not encode the snapshot');
      return await this.storage.save(blob, 'photo', { width: canvas.width, height: canvas.height, mimeType: 'image/jpeg' });
    } finally {
      if (!this.session) this.closeSources();
    }
  }

  /** Starts recording the call. Throws if the browser can't. */
  async start(): Promise<void> {
    if (this.session || this.starting) return;
    if (!this.supported) throw new Error('Recording is not supported in this browser');
    this.starting = true;
    this.openSources();
    let audio: AudioContext | null = null;
    try {
      await this.waitForFrames();

      // The size is fixed for the WHOLE recording: changing a canvas's size
      // mid-recording breaks MediaRecorder in some browsers. A screen share
      // later on is simply letterboxed into it.
      const { width, height } = recordingSize(this.remoteVideo);
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D is not available');
      const video = canvas.captureStream(RECORDING_FPS).getVideoTracks();

      audio = new AudioContext();
      const destination = audio.createMediaStreamDestination();
      const mimeType = pickSupportedVideoMimeType();
      const recorder = new MediaRecorder(
        new MediaStream([...video, ...destination.stream.getAudioTracks()]),
        mimeType ? { mimeType } : undefined,
      );

      const session: Session = {
        canvas,
        ctx,
        recorder,
        audio,
        destination,
        inputs: new Map(),
        chunks: [],
        startedAt: performance.now(),
        raf: 0,
        timer: setInterval(() => this.seconds.update((s) => s + 1), 1000),
      };
      recorder.ondataavailable = (e: BlobEvent) => {
        if (e.data && e.data.size > 0) session.chunks.push(e.data);
      };
      this.session = session;
      this.syncAudio();

      // ⚠️ Browsers pause requestAnimationFrame in a background tab: the
      // picture freezes there (the sound keeps going).
      const draw = () => {
        drawCallFrame(ctx, width, height, this.frame(this.remoteVideo), this.localFrame());
        session.raf = requestAnimationFrame(draw);
      };
      draw();
      recorder.start(1000); // a chunk every second: a crash loses at most 1 s
      void audio.resume().catch(() => undefined);

      this.seconds.set(0);
      this.recording.set(true);
      rtcLog('⏺️', '[recorder] started', { width, height, mimeType: recorder.mimeType || mimeType });
    } catch (err) {
      if (this.session) this.teardown(this.session);
      else void audio?.close().catch(() => undefined);
      this.session = null;
      this.closeSources();
      throw err;
    } finally {
      this.starting = false;
    }
  }

  /**
   * Stops and saves the recording to the gallery.
   * Resolves `null` if nothing was recording (or nothing was captured).
   */
  async stop(): Promise<MediaItem | null> {
    const session = this.session;
    if (!session) return null;
    this.session = null;
    this.recording.set(false);

    const { recorder } = session;
    const mimeType = recorder.mimeType || pickSupportedVideoMimeType() || 'video/webm';
    // The last chunk arrives (dataavailable) BEFORE the stop event.
    await new Promise<void>((resolve) => {
      if (recorder.state === 'inactive') return resolve();
      recorder.onstop = () => resolve();
      recorder.stop();
    });
    const duration = (performance.now() - session.startedAt) / 1000;
    this.teardown(session);
    this.seconds.set(0);
    this.closeSources();

    const blob = new Blob(session.chunks, { type: mimeType });
    rtcLog('⏹️', '[recorder] stopped', { seconds: Math.round(duration), bytes: blob.size });
    if (blob.size === 0) return null;
    return this.storage.save(blob, 'video', { duration, mimeType });
  }

  /** What you send: the shared screen, or your camera. */
  private localSource(): MediaStream | null {
    return this.media.screenStream() ?? this.media.localStream();
  }

  /** Your inset, unless your camera is off (no black box). */
  private localFrame(): FrameSource | null {
    if (!this.media.camEnabled() && !this.media.sharing()) return null;
    return this.frame(this.localVideo);
  }

  private frame(video: HTMLVideoElement | null): FrameSource | null {
    if (!video?.srcObject || !video.videoWidth || !video.videoHeight) return null;
    return { source: video, width: video.videoWidth, height: video.videoHeight };
  }

  private openSources(): void {
    this.remoteVideo ??= hiddenVideo();
    this.localVideo ??= hiddenVideo();
    this.attach(this.peer.remoteStream(), this.localSource());
  }

  private closeSources(): void {
    for (const video of [this.remoteVideo, this.localVideo]) {
      if (video) video.srcObject = null;
    }
    this.remoteVideo = this.localVideo = null;
  }

  private attach(remote: MediaStream | null, local: MediaStream | null): void {
    if (this.remoteVideo) setStream(this.remoteVideo, remote);
    if (this.localVideo) setStream(this.localVideo, local);
  }

  private async waitForFrames(): Promise<void> {
    await Promise.all([this.remoteVideo, this.localVideo].map((v) => v && firstFrame(v)));
  }

  /**
   * Mixes every current audio track (theirs + your mic) into the recording.
   * Your mic muted = `track.enabled = false` = silence: mute is respected.
   *
   * (Chrome only feeds a REMOTE WebRTC track into WebAudio while it is also
   * playing in a media element. It is: the room's <video>.)
   */
  private syncAudio(): void {
    const session = this.session;
    if (!session) return;
    const tracks = [
      ...(this.peer.remoteStream()?.getAudioTracks() ?? []),
      ...(this.media.localStream()?.getAudioTracks() ?? []),
    ];
    const ids = new Set(tracks.map((t) => t.id));
    for (const [id, input] of session.inputs) {
      if (ids.has(id)) continue;
      input.disconnect();
      session.inputs.delete(id);
    }
    for (const track of tracks) {
      if (session.inputs.has(track.id)) continue;
      const input = session.audio.createMediaStreamSource(new MediaStream([track]));
      input.connect(session.destination);
      session.inputs.set(track.id, input);
    }
  }

  private teardown(session: Session): void {
    cancelAnimationFrame(session.raf);
    clearInterval(session.timer);
    for (const input of session.inputs.values()) input.disconnect();
    session.inputs.clear();
    session.recorder.stream.getTracks().forEach((t) => t.stop());
    void session.audio.close().catch(() => undefined);
  }
}

/** Even numbers, at most 1280 on the long side, from their video's size. */
export function recordingSize(video: HTMLVideoElement | null): { width: number; height: number } {
  const w = video?.videoWidth || FALLBACK_SIZE.width;
  const h = video?.videoHeight || FALLBACK_SIZE.height;
  const scale = Math.min(1, MAX_RECORDING_SIDE / Math.max(w, h));
  const even = (n: number) => Math.max(2, Math.round((n * scale) / 2) * 2); // encoders want even sizes
  return { width: even(w), height: even(h) };
}

function hiddenVideo(): HTMLVideoElement {
  const video = document.createElement('video');
  video.muted = true; // the sound is mixed separately (and must not play twice)
  video.playsInline = true;
  return video;
}

function setStream(video: HTMLVideoElement, stream: MediaStream | null): void {
  if (video.srcObject === stream) return;
  video.srcObject = stream;
  if (stream) void video.play()?.catch(() => undefined);
}

/** Resolves once the video has a frame to draw, or after FRAME_WAIT_MS anyway. */
function firstFrame(video: HTMLVideoElement): Promise<void> {
  if (!video.srcObject || video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      video.removeEventListener('loadeddata', done);
      resolve();
    };
    const timer = setTimeout(done, FRAME_WAIT_MS);
    video.addEventListener('loadeddata', done);
  });
}
