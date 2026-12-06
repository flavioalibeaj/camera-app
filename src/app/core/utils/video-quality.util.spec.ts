import {
  BATTERY_SAVER_STORAGE_KEY,
  cameraConstraints,
  readBatterySaver,
  SAVER_SEND_LIMITS,
  saveBatterySaver,
  withSendLimits,
} from './video-quality.util';

describe('video quality', () => {
  afterEach(() => localStorage.clear());

  it('normal camera constraints are the unchanged 720p ones', () => {
    expect(cameraConstraints('user', false)).toEqual({ facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } });
  });

  it('battery saver asks for 360p and caps the frame rate', () => {
    expect(cameraConstraints('environment', true)).toEqual({
      facingMode: 'environment',
      width: { ideal: 640 },
      height: { ideal: 360 },
      frameRate: { ideal: 20, max: 20 },
    });
  });

  it('withSendLimits() adds caps and keeps what the browser put there', () => {
    const encodings = [{ active: true, rid: 'a' }] as RTCRtpEncodingParameters[];
    expect(withSendLimits(encodings, SAVER_SEND_LIMITS)).toEqual([{ active: true, rid: 'a', maxBitrate: 600_000, maxFramerate: 20 }]);
  });

  it('withSendLimits(…, null) removes the caps', () => {
    const encodings = [{ active: true, maxBitrate: 600_000, maxFramerate: 20 }] as RTCRtpEncodingParameters[];
    expect(withSendLimits(encodings, null)).toEqual([{ active: true }]);
  });

  it('remembers the choice', () => {
    expect(readBatterySaver()).toBe(false);
    saveBatterySaver(true);
    expect(localStorage.getItem(BATTERY_SAVER_STORAGE_KEY)).toBe('on');
    expect(readBatterySaver()).toBe(true);
    saveBatterySaver(false);
    expect(readBatterySaver()).toBe(false);
  });
});
