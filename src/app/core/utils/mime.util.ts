export const VIDEO_MIME_CANDIDATES = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
  'video/mp4',
] as const;

/**
 * Returns the first video MIME type the browser's MediaRecorder supports,
 * or an empty string (let the browser pick) if none match / MediaRecorder is missing.
 */
export function pickSupportedVideoMimeType(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  return VIDEO_MIME_CANDIDATES.find((type) => MediaRecorder.isTypeSupported(type)) ?? '';
}

/** File extension for a stored MIME type (`video/webm;codecs=…` → `webm`). */
export function extensionForMime(mimeType: string): string {
  const base = mimeType.split(';')[0].trim().toLowerCase();
  switch (base) {
    case 'image/jpeg':
      return 'jpg';
    case 'image/png':
      return 'png';
    case 'video/mp4':
    case 'video/quicktime':
      return 'mp4';
    case 'video/webm':
      return 'webm';
    default:
      return base.split('/')[1] ?? 'bin';
  }
}
