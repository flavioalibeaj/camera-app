import { computed, Injectable, signal } from '@angular/core';
import { CameraError, FacingMode, mapCameraError } from './camera.service';

/**
 * Owns the LOCAL media for a call: your own camera + microphone.
 *
 * Vocabulary:
 * - A `MediaStream` is a container. For a call it holds 1 audio + 1 video track.
 * - A `MediaStreamTrack` is one live source (the mic, or the camera).
 *   WebRTC sends *tracks*: in Milestone 3 each one is handed to
 *   `pc.addTrack(track, stream)`.
 *
 * The stream lives in this root service (not in a component) so it survives
 * the hop from the lobby ("green room") to the room: you start the call with
 * the same mic/camera state you chose in the lobby.
 *
 * Coming later: `flip()` and `startScreenShare()` (Milestone 6) need the peer
 * connection's `replaceTrack`, so they are added together with it.
 */
@Injectable({ providedIn: 'root' })
export class MediaService {
  readonly localStream = signal<MediaStream | null>(null);
  /** What the user chose. Kept across restarts of the stream. */
  readonly micEnabled = signal(true);
  readonly camEnabled = signal(true);
  readonly facingMode = signal<FacingMode>('user'); // selfie camera by default for calls
  readonly error = signal<CameraError | null>(null);
  /** True while the browser's permission prompt / camera start-up is pending. */
  readonly starting = signal(false);

  readonly hasAudio = computed(() => (this.localStream()?.getAudioTracks().length ?? 0) > 0);
  readonly hasVideo = computed(() => (this.localStream()?.getVideoTracks().length ?? 0) > 0);

  /** Bumped on every start/stop so a slow getUserMedia can't revive a stopped camera. */
  private generation = 0;

  /** Opens camera + mic. Resolves `true` on success; on failure `error` is set. */
  async start(): Promise<boolean> {
    // Browsers only expose the camera on "secure" pages: https:// or localhost.
    // On http://192.168.x.x (your phone on the LAN) `mediaDevices` is undefined.
    if (typeof window !== 'undefined' && window.isSecureContext === false) {
      this.error.set('insecure-context');
      return false;
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      this.error.set('unsupported');
      return false;
    }

    this.stopAll();
    const generation = ++this.generation;
    this.starting.set(true);

    // `ideal` = "try to get this, but give me whatever is closest".
    // (`exact` would throw OverconstrainedError on a camera that can't do 720p.)
    const video: MediaTrackConstraints = {
      facingMode: this.facingMode(),
      width: { ideal: 1280 },
      height: { ideal: 720 },
    };
    // For calls these matter a lot: without echo cancellation the other person
    // hears themselves coming back out of your speakers.
    const audio: MediaTrackConstraints = { echoCancellation: true, noiseSuppression: true };

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video, audio });
      } catch {
        // No microphone, or only the mic is blocked: still let them join with video.
        stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
      }

      if (generation !== this.generation) {
        // The user left (stopAll ran) while the prompt was open: release it right away.
        stream.getTracks().forEach((t) => t.stop());
        return false;
      }

      // Re-apply the user's choice: muting in the lobby and then restarting
      // must not silently unmute you.
      stream.getAudioTracks().forEach((t) => (t.enabled = this.micEnabled()));
      stream.getVideoTracks().forEach((t) => (t.enabled = this.camEnabled()));

      this.localStream.set(stream);
      this.error.set(null);
      return true;
    } catch (err) {
      if (generation === this.generation) this.error.set(mapCameraError(err));
      return false;
    } finally {
      if (generation === this.generation) this.starting.set(false);
    }
  }

  /**
   * Mute / unmute.
   *
   * We flip `track.enabled` instead of calling `track.stop()`:
   * - the track stays attached to the RTCPeerConnection, so NO renegotiation
   *   (no new offer/answer) is needed. The other side simply receives silence;
   * - unmuting is instant and never shows a new permission prompt;
   * - `stop()` is permanent: a stopped track can never be restarted.
   */
  toggleMic(): void {
    const enabled = !this.micEnabled();
    this.micEnabled.set(enabled);
    this.localStream()?.getAudioTracks().forEach((t) => (t.enabled = enabled));
  }

  /**
   * Camera on / off. Same idea as `toggleMic()`: a disabled video track sends
   * black frames. Notice the camera LED stays on: the device is still open.
   * Only `stopAll()` (hang up) releases it and turns the light off.
   */
  toggleCamera(): void {
    const enabled = !this.camEnabled();
    this.camEnabled.set(enabled);
    this.localStream()?.getVideoTracks().forEach((t) => (t.enabled = enabled));
  }

  /** Releases camera + mic (the browser's recording indicator goes away). */
  stopAll(): void {
    this.generation++;
    this.starting.set(false);
    this.localStream()
      ?.getTracks()
      .forEach((t) => t.stop());
    this.localStream.set(null);
  }
}
