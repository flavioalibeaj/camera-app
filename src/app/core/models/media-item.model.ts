export type MediaType = 'photo' | 'video';

export interface MediaItem {
  id: string; // uuid
  type: MediaType;
  mimeType: string; // e.g. image/jpeg, video/webm, video/mp4
  blob: Blob;
  thumbnail: string; // small JPEG data URL (max 320px on longest side)
  size: number; // bytes
  width?: number;
  height?: number;
  duration?: number; // seconds, videos only
  createdAt: number; // Date.now()
}

/** Optional metadata passed to `MediaStorageService.save()`. */
export type MediaMeta = Partial<Pick<MediaItem, 'width' | 'height' | 'duration' | 'mimeType' | 'createdAt'>>;

export interface StorageUsage {
  usage: number;
  quota: number;
  /** 0–100 */
  percent: number;
}
