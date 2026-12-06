/**
 * Battery saver: lighter video for the device that SENDS it.
 *
 * Encoding video is the hardest work a phone does in a call, and it turns into
 * heat. The encoder's load grows with pixels × frames per second, and the
 * bitrate decides how hard it works on each frame. Battery saver lowers all three:
 *
 *               normal (default)        battery saver
 *   camera      1280×720, its own fps   640×360, 20 fps
 *   sending     no cap                  600 kbps, 20 fps
 *
 * For a face on a phone screen, 360p at 20 fps still looks fine.
 */

/** The send caps for `RTCRtpSender.setParameters()`. `null` = no cap. */
export interface SendLimits {
  /** Bits per second. */
  maxBitrate: number;
  maxFramerate: number;
}

export const SAVER_SEND_LIMITS: SendLimits = { maxBitrate: 600_000, maxFramerate: 20 };

/** `localStorage` key: the choice is kept for the next call and the next visit. */
export const BATTERY_SAVER_STORAGE_KEY = 'call.batterySaver';

/**
 * Camera constraints. `ideal` = "the closest you can do" (`exact` would throw
 * OverconstrainedError on a camera that can't). The frame-rate `max` is a real
 * cap: without it the camera would keep producing 30 fps.
 */
export function cameraConstraints(facingMode: string, saver: boolean): MediaTrackConstraints {
  if (!saver) return { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } };
  return {
    facingMode,
    width: { ideal: 640 },
    height: { ideal: 360 },
    frameRate: { ideal: SAVER_SEND_LIMITS.maxFramerate, max: SAVER_SEND_LIMITS.maxFramerate },
  };
}

/**
 * The sender's encodings with the caps applied (or removed, for `null`).
 * Everything else the browser put there is kept: `setParameters()` rejects
 * parameters that differ from `getParameters()` in anything but the encodings.
 */
export function withSendLimits(
  encodings: RTCRtpEncodingParameters[],
  limits: SendLimits | null,
): RTCRtpEncodingParameters[] {
  return encodings.map((encoding) => {
    const { maxBitrate: _bitrate, maxFramerate: _framerate, ...rest } = encoding;
    return limits ? { ...rest, maxBitrate: limits.maxBitrate, maxFramerate: limits.maxFramerate } : rest;
  });
}

export function readBatterySaver(): boolean {
  try {
    return localStorage.getItem(BATTERY_SAVER_STORAGE_KEY) === 'on';
  } catch {
    return false; // storage blocked (private mode, sandboxed frame…)
  }
}

export function saveBatterySaver(on: boolean): void {
  try {
    localStorage.setItem(BATTERY_SAVER_STORAGE_KEY, on ? 'on' : 'off');
  } catch {
    // Not saved: it still applies to this call.
  }
}
