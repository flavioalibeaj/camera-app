import { computed, inject, Injectable, signal } from '@angular/core';
import { CameraError, FacingMode, mapCameraError } from './camera.service';
import { PeerConnectionService } from './peer-connection.service';
import { cameraConstraints, readBatterySaver, SAVER_SEND_LIMITS, saveBatterySaver } from '../utils/video-quality.util';

/**
 * Owns the LOCAL media for a call: your own camera + microphone.
 *
 * Vocabulary:
 * - A `MediaStream` is a container. For a call it holds 1 audio + 1 video track.
 * - A `MediaStreamTrack` is one live source (the mic, or the camera).
 *   WebRTC sends *tracks*: `PeerConnectionService` hands each one to
 *   `pc.addTrack(track, stream)`.
 *
 * The stream lives in this root service (not in a component) so it survives
 * the hop from the lobby ("green room") to the room: you start the call with
 * the same mic/camera state you chose in the lobby.
 *
 * Switching the camera (`flip()`) or sharing the screen (`startScreenShare()`)
 * swaps the outgoing video inside the live connection with
 * `PeerConnectionService.replaceVideoTrack()`.
 */
@Injectable({ providedIn: 'root' })
export class MediaService {
  private readonly peer = inject(PeerConnectionService);

  readonly localStream = signal<MediaStream | null>(null);
  /** What the user chose. Kept across restarts of the stream. */
  readonly micEnabled = signal(true);
  readonly camEnabled = signal(true);
  readonly facingMode = signal<FacingMode>('user'); // selfie camera by default for calls
  readonly error = signal<CameraError | null>(null);
  /** True while the browser's permission prompt / camera start-up is pending. */
  readonly starting = signal(false);
  /** True while `flip()` swaps cameras (the button is disabled meanwhile). */
  readonly switching = signal(false);
  /** Front + back camera? Only then does a flip button make sense. */
  readonly hasMultipleCameras = signal(false);
  /** Your shared screen/window/tab while screen sharing, else null. */
  readonly screenStream = signal<MediaStream | null>(null);
  readonly sharing = computed(() => this.screenStream() !== null);
  /** Phones (and old browsers) have no `getDisplayMedia`. */
  readonly canScreenShare = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getDisplayMedia;

  /** Lighter video to keep the phone cool (see video-quality.util.ts). Remembered between visits. */
  readonly batterySaver = signal(readBatterySaver());

  readonly hasAudio = computed(() => (this.localStream()?.getAudioTracks().length ?? 0) > 0);
  readonly hasVideo = computed(() => (this.localStream()?.getVideoTracks().length ?? 0) > 0);

  /** Bumped on every start/stop so a slow getUserMedia can't revive a stopped camera. */
  private generation = 0;

  constructor() {
    // A saved "on" must cap the very first call too.
    if (this.batterySaver()) void this.peer.setSendLimits(SAVER_SEND_LIMITS);
  }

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

    const video = this.videoConstraints();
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
      void this.detectCameras();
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

  /**
   * Front ↔ back camera, during a call or not.
   *
   * 1. Stop the current camera FIRST. Most phones can't run both cameras at
   *    once: asking for the second while the first is open fails with
   *    NotReadableError.
   * 2. Open the other one (video only: the microphone keeps running, so the
   *    other person never stops hearing you).
   * 3. Hand the new track to the connection with `replaceTrack`: no new
   *    offer/answer, the call doesn't drop.
   * If the other camera can't be opened, the previous one is reopened.
   *
   * Resolves `true` when the camera was switched.
   */
  async flip(): Promise<boolean> {
    const stream = this.localStream();
    // While sharing, the camera isn't what's being sent: nothing to flip.
    if (!stream || this.switching() || this.sharing()) return false;
    this.switching.set(true);
    const previous = this.facingMode();
    const generation = this.generation;
    try {
      this.facingMode.set(previous === 'user' ? 'environment' : 'user');
      if (await this.reopenCamera(stream, generation)) return true;

      // Roll back to the camera we had (unless the user hung up meanwhile).
      this.facingMode.set(previous);
      if (generation === this.generation) await this.reopenCamera(stream, generation);
      return false;
    } finally {
      this.switching.set(false);
    }
  }

  /**
   * Sends your screen instead of your camera.
   *
   * `getDisplayMedia` always shows the browser's own picker: a page can never
   * capture your screen silently. Cancelling the picker rejects with
   * NotAllowedError, which is not an error worth showing: nothing happens.
   *
   * The camera stays open meanwhile (its light stays on), so switching back
   * is instant and needs no new permission.
   */
  async startScreenShare(): Promise<boolean> {
    if (!this.canScreenShare || !this.localStream() || this.sharing()) return false;
    const generation = this.generation;

    let screen: MediaStream;
    try {
      screen = await navigator.mediaDevices.getDisplayMedia({ video: true });
    } catch {
      return false; // picker cancelled
    }
    const track = screen.getVideoTracks()[0];
    if (!track || generation !== this.generation || this.sharing()) {
      screen.getTracks().forEach((t) => t.stop()); // hung up while the picker was open
      return false;
    }

    // Tells the encoder this is text/slides: keep it sharp (resolution) rather
    // than smooth (frame rate), the opposite of what suits a face ('motion').
    track.contentHint = 'detail';
    // The browser's own "Stop sharing" bar ends the track: switch back then too.
    track.onended = () => void this.stopScreenShare();

    this.screenStream.set(screen);
    await this.peer.replaceVideoTrack(track);
    return true;
  }

  /** Back to the camera. */
  async stopScreenShare(): Promise<void> {
    const screen = this.screenStream();
    if (!screen) return;
    this.stopScreen(screen);
    const camera = this.localStream()?.getVideoTracks()[0];
    if (camera) await this.peer.replaceVideoTrack(camera);
  }

  /**
   * Battery saver on/off, during a call or before it. Two independent knobs,
   * both changed live (no new offer/answer, the call doesn't blink):
   * 1. the camera itself captures fewer pixels and frames (`applyConstraints`);
   * 2. the encoder gets a bitrate and frame-rate cap (`setSendLimits`). This
   *    one also covers a shared screen, and holds even on a camera that
   *    ignored step 1.
   */
  async setBatterySaver(on: boolean): Promise<void> {
    this.batterySaver.set(on);
    saveBatterySaver(on);
    await Promise.all([this.peer.setSendLimits(on ? SAVER_SEND_LIMITS : null), this.retuneCamera()]);
  }

  toggleBatterySaver(): Promise<void> {
    return this.setBatterySaver(!this.batterySaver());
  }

  /** Releases camera + mic (the browser's recording indicator goes away). */
  stopAll(): void {
    this.generation++;
    this.starting.set(false);
    const screen = this.screenStream();
    if (screen) this.stopScreen(screen);
    this.localStream()
      ?.getTracks()
      .forEach((t) => t.stop());
    this.localStream.set(null);
  }

  private stopScreen(screen: MediaStream): void {
    this.screenStream.set(null);
    screen.getTracks().forEach((t) => {
      t.onended = null;
      t.stop();
    });
  }

  private videoConstraints(): MediaTrackConstraints {
    return cameraConstraints(this.facingMode(), this.batterySaver());
  }

  /** Applies the current quality to the open camera, without reopening it. */
  private async retuneCamera(): Promise<void> {
    const track = this.localStream()?.getVideoTracks()[0];
    if (!track?.applyConstraints) return; // no camera yet: `start()` uses the new constraints
    // Without `facingMode`: this must never switch cameras.
    const { facingMode: _facingMode, ...constraints } = this.videoConstraints();
    try {
      await track.applyConstraints(constraints);
    } catch (err) {
      // Some cameras refuse: the send caps still lighten the encoder.
      console.warn('applyConstraints failed', err);
    }
  }

  /** Swaps the video track of `current` for a new one with the current `facingMode`. */
  private async reopenCamera(current: MediaStream, generation: number): Promise<boolean> {
    current.getVideoTracks().forEach((t) => t.stop());

    let track: MediaStreamTrack | undefined;
    try {
      const fresh = await navigator.mediaDevices.getUserMedia({ video: this.videoConstraints(), audio: false });
      track = fresh.getVideoTracks()[0];
    } catch {
      return false;
    }
    if (!track) return false;
    if (generation !== this.generation) {
      track.stop(); // hung up while the camera was opening
      return false;
    }

    track.enabled = this.camEnabled(); // a camera that was off stays off
    // A NEW stream object (same mic + new camera): setting the signal to the
    // same, mutated object would not notify anyone, and the preview would not update.
    this.localStream.set(new MediaStream([...current.getAudioTracks(), track]));
    await this.peer.replaceVideoTrack(track);
    return true;
  }

  /** Counts cameras. Labels/counts are only reliable after permission was granted. */
  private async detectCameras(): Promise<void> {
    try {
      const devices = (await navigator.mediaDevices.enumerateDevices?.()) ?? [];
      this.hasMultipleCameras.set(devices.filter((d) => d.kind === 'videoinput').length > 1);
    } catch {
      this.hasMultipleCameras.set(false);
    }
  }
}
