import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { pickSupportedVideoMimeType } from '../utils/mime.util';

export type FacingMode = 'user' | 'environment';
export type Resolution = '720p' | '1080p';
export type CameraPermission = 'prompt' | 'granted' | 'denied' | 'unsupported';
export type CameraError = 'permission-denied' | 'no-camera' | 'unsupported' | 'insecure-context' | 'unknown';

export interface RecordingResult {
  blob: Blob;
  duration: number;
  mimeType: string;
}

export const RESOLUTIONS: Record<Resolution, { width: number; height: number }> = {
  '720p': { width: 1280, height: 720 },
  '1080p': { width: 1920, height: 1080 },
};

/** Maps a getUserMedia / environment error to the app's `CameraError` union. */
export function mapCameraError(err: unknown): CameraError {
  const name = (err as { name?: string } | null)?.name;
  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError': // legacy Chrome name
      return 'permission-denied';
    case 'NotFoundError':
    case 'DevicesNotFoundError': // legacy Chrome name
    case 'OverconstrainedError':
    case 'ConstraintNotSatisfiedError': // legacy Chrome name
      return 'no-camera';
    default:
      return 'unknown';
  }
}

/** Wraps getUserMedia + MediaRecorder and exposes their state as signals. */
@Injectable({ providedIn: 'root' })
export class CameraService {
  readonly stream = signal<MediaStream | null>(null);
  readonly facingMode = signal<FacingMode>('environment');
  readonly resolution = signal<Resolution>('1080p');
  readonly isRecording = signal(false);
  readonly recordingSeconds = signal(0);
  readonly error = signal<CameraError | null>(null);
  readonly permission = signal<CameraPermission>('prompt');
  /** True while a getUserMedia request is in flight. */
  readonly starting = signal(false);
  readonly hasAudio = computed(() => (this.stream()?.getAudioTracks().length ?? 0) > 0);

  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private recordingStartedAt = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  /** Incremented on every start/stop so a slow getUserMedia can't revive a stopped camera. */
  private generation = 0;

  constructor() {
    void this.initPermission();
    inject(DestroyRef).onDestroy(() => this.stop());
  }

  /** Opens the camera. Resolves to `true` on success; on failure `error` is set. */
  async start(): Promise<boolean> {
    if (typeof window !== 'undefined' && window.isSecureContext === false) {
      this.error.set('insecure-context');
      return false;
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      this.error.set('unsupported');
      this.permission.set('unsupported');
      return false;
    }

    this.stop();
    const generation = ++this.generation;
    this.starting.set(true);
    const { width, height } = RESOLUTIONS[this.resolution()];
    const video: MediaTrackConstraints = {
      facingMode: { ideal: this.facingMode() },
      width: { ideal: width },
      height: { ideal: height },
    };

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video, audio: true });
      } catch {
        // No microphone, or microphone blocked: fall back to video only.
        stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
      }
      if (generation !== this.generation) {
        stopTracks(stream);
        return false;
      }
      this.stream.set(stream);
      this.error.set(null);
      this.permission.set('granted');
      return true;
    } catch (err) {
      if (generation !== this.generation) return false;
      const mapped = mapCameraError(err);
      this.error.set(mapped);
      if (mapped === 'permission-denied') this.permission.set('denied');
      return false;
    } finally {
      if (generation === this.generation) this.starting.set(false);
    }
  }

  /** Stops every track and clears the stream. */
  stop(): void {
    this.generation++;
    this.starting.set(false);
    if (this.recorder && this.recorder.state !== 'inactive') {
      this.recorder.stop();
    }
    this.clearTimer();
    this.isRecording.set(false);
    const stream = this.stream();
    if (stream) stopTracks(stream);
    this.stream.set(null);
  }

  /**
   * Switches between front and rear camera.
   * Resolves to `false` (without changing anything) when there is no other camera.
   */
  async flip(): Promise<boolean> {
    if (this.isRecording()) return false;
    if (navigator.mediaDevices?.enumerateDevices) {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        if (devices.filter((d) => d.kind === 'videoinput').length < 2) return false;
      } catch {
        /* can't tell: try anyway */
      }
    }
    const previous = this.facingMode();
    this.facingMode.set(previous === 'user' ? 'environment' : 'user');
    this.stop();
    if (await this.start()) return true;
    this.facingMode.set(previous);
    await this.start();
    return false;
  }

  async setResolution(resolution: Resolution): Promise<void> {
    if (resolution === this.resolution()) return;
    this.resolution.set(resolution);
    if (this.stream() && !this.isRecording()) await this.start();
  }

  /**
   * Grabs the current frame at native resolution as a JPEG.
   * The preview is only mirrored with CSS, so the raw frame drawn here is already un-mirrored.
   */
  capturePhoto(videoEl: HTMLVideoElement): Promise<Blob> {
    return new Promise((resolve, reject) => {
      const width = videoEl.videoWidth;
      const height = videoEl.videoHeight;
      if (!width || !height) {
        reject(new Error('Camera is not ready yet'));
        return;
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas is not supported'));
        return;
      }
      ctx.drawImage(videoEl, 0, 0, width, height);
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not encode photo'))), 'image/jpeg', 0.9);
    });
  }

  startRecording(): void {
    const stream = this.stream();
    if (!stream) throw new Error('Camera is not started');
    if (this.isRecording()) return;
    if (typeof MediaRecorder === 'undefined') throw new Error('Recording is not supported in this browser');

    const mimeType = pickSupportedVideoMimeType();
    const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    this.chunks = [];
    recorder.ondataavailable = (e: BlobEvent) => {
      if (e.data && e.data.size > 0) this.chunks.push(e.data);
    };
    recorder.start(1000);
    this.recorder = recorder;
    this.recordingStartedAt = performance.now();
    this.recordingSeconds.set(0);
    this.isRecording.set(true);
    this.clearTimer();
    this.timer = setInterval(() => this.recordingSeconds.update((s) => s + 1), 1000);
  }

  stopRecording(): Promise<RecordingResult> {
    const recorder = this.recorder;
    if (!recorder) return Promise.reject(new Error('Not recording'));

    return new Promise<RecordingResult>((resolve, reject) => {
      const finish = () => {
        const mimeType = recorder.mimeType || pickSupportedVideoMimeType() || 'video/webm';
        const blob = new Blob(this.chunks, { type: mimeType });
        const duration = (performance.now() - this.recordingStartedAt) / 1000;
        this.chunks = [];
        this.recorder = null;
        this.clearTimer();
        this.isRecording.set(false);
        resolve({ blob, duration, mimeType });
      };
      recorder.onerror = (e) => {
        this.recorder = null;
        this.clearTimer();
        this.isRecording.set(false);
        reject((e as Event & { error?: unknown }).error ?? new Error('Recording failed'));
      };
      if (recorder.state === 'inactive') {
        finish();
      } else {
        recorder.onstop = finish;
        recorder.stop();
      }
    });
  }

  private clearTimer(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private async initPermission(): Promise<void> {
    if (typeof navigator === 'undefined') return;
    if (!navigator.mediaDevices?.getUserMedia) {
      this.permission.set('unsupported');
      return;
    }
    try {
      const status = await navigator.permissions?.query({ name: 'camera' as PermissionName });
      if (!status) return;
      const apply = () => {
        const state = status.state as CameraPermission;
        // Don't overwrite a live 'granted' with a stale 'prompt'.
        if (state === 'prompt' && this.stream()) return;
        this.permission.set(state);
        if (state === 'denied') this.error.set('permission-denied');
        else if (this.error() === 'permission-denied') this.error.set(null);
      };
      apply();
      status.onchange = apply;
    } catch {
      /* 'camera' permission name not supported (e.g. older Firefox) */
    }
  }
}

function stopTracks(stream: MediaStream): void {
  stream.getTracks().forEach((t) => t.stop());
}
