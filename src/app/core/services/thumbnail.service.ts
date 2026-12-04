import { Injectable } from '@angular/core';

export const THUMBNAIL_MAX_SIZE = 320;
const THUMBNAIL_QUALITY = 0.8;
const LOAD_TIMEOUT_MS = 10_000;

export interface VideoThumbnail {
  thumbnail: string;
  duration: number;
  width: number;
  height: number;
}

/** Builds small JPEG data-URL thumbnails for photos and videos. */
@Injectable({ providedIn: 'root' })
export class ThumbnailService {
  /** Returns a JPEG data URL at most 320px on its longest side. */
  async fromImage(blob: Blob): Promise<string> {
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      img.decoding = 'async';
      await withTimeout(
        new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () => reject(new Error('Could not load image'));
          img.src = url;
        }),
      );
      return drawScaled(img, img.naturalWidth, img.naturalHeight);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async fromVideo(blob: Blob): Promise<VideoThumbnail> {
    const url = URL.createObjectURL(blob);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.setAttribute('muted', '');
    video.setAttribute('playsinline', '');
    try {
      video.src = url;
      await withTimeout(once(video, 'loadedmetadata'));

      let duration = video.duration;
      // WebM from MediaRecorder often reports Infinity until the browser has scanned the file.
      if (!Number.isFinite(duration)) {
        const changed = once(video, 'durationchange');
        video.currentTime = Number.MAX_SAFE_INTEGER;
        await withTimeout(changed).catch(() => undefined);
        duration = Number.isFinite(video.duration) ? video.duration : 0;
        video.currentTime = 0;
        await withTimeout(once(video, 'seeked')).catch(() => undefined);
      }

      const target = Math.min(0.1, duration / 2 || 0);
      const seeked = once(video, 'seeked');
      video.currentTime = target;
      await withTimeout(seeked).catch(() => undefined);
      if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
        await withTimeout(once(video, 'loadeddata')).catch(() => undefined);
      }

      const width = video.videoWidth;
      const height = video.videoHeight;
      return { thumbnail: drawScaled(video, width, height), width, height, duration };
    } finally {
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
    }
  }
}

function drawScaled(source: CanvasImageSource, width: number, height: number): string {
  const w = width || THUMBNAIL_MAX_SIZE;
  const h = height || THUMBNAIL_MAX_SIZE;
  const scale = Math.min(1, THUMBNAIL_MAX_SIZE / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', THUMBNAIL_QUALITY);
}

function once(target: EventTarget, event: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const onEvent = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error(`Media error while waiting for ${event}`));
    };
    const cleanup = () => {
      target.removeEventListener(event, onEvent);
      target.removeEventListener('error', onError);
    };
    target.addEventListener(event, onEvent);
    target.addEventListener('error', onError);
  });
}

function withTimeout<T>(promise: Promise<T>, ms = LOAD_TIMEOUT_MS): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out')), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}
