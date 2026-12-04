import { ChangeDetectionStrategy, Component, computed, effect, ElementRef, inject, input, viewChild } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MediaService } from '../../core/services/media.service';

/**
 * What you send: your camera (mirrored when it's the selfie camera) or your
 * shared screen, with mic/camera toggles on top.
 */
@Component({
  selector: 'app-local-preview',
  imports: [MatButtonModule, MatIconModule, MatProgressSpinnerModule, MatTooltipModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!--
      autoplay:    start playing as soon as the stream is attached.
      muted:       it's YOUR mic: playing it back would make you hear yourself
                   (and browsers only allow autoplay for muted videos anyway).
      playsinline: without it, iOS Safari jumps to fullscreen playback.
    -->
    <video #video class="video" autoplay muted playsinline [class.hidden]="!media.camEnabled() && !media.sharing()" [class.mirrored]="mirrored()" aria-label="Your camera preview"></video>

    @if (!media.camEnabled() && !media.sharing()) {
      <div class="placeholder" role="img" aria-label="Camera is off">
        <mat-icon>videocam_off</mat-icon>
      </div>
    } @else if (media.starting() && !media.localStream()) {
      <div class="placeholder">
        <mat-progress-spinner mode="indeterminate" diameter="40" aria-label="Starting camera" />
      </div>
    }

    @if (showControls()) {
      <div class="controls">
        <button
          mat-mini-fab
          class="toggle"
          [class.off]="!media.micEnabled()"
          (click)="media.toggleMic()"
          [disabled]="!media.hasAudio()"
          [attr.aria-label]="media.micEnabled() ? 'Mute microphone' : 'Unmute microphone'"
          [attr.aria-pressed]="!media.micEnabled()"
          [matTooltip]="!media.hasAudio() ? 'No microphone' : media.micEnabled() ? 'Mute' : 'Unmute'"
        >
          <mat-icon>{{ media.micEnabled() ? 'mic' : 'mic_off' }}</mat-icon>
        </button>
        <button
          mat-mini-fab
          class="toggle"
          [class.off]="!media.camEnabled()"
          (click)="media.toggleCamera()"
          [attr.aria-label]="media.camEnabled() ? 'Turn camera off' : 'Turn camera on'"
          [attr.aria-pressed]="!media.camEnabled()"
          [matTooltip]="media.camEnabled() ? 'Turn camera off' : 'Turn camera on'"
        >
          <mat-icon>{{ media.camEnabled() ? 'videocam' : 'videocam_off' }}</mat-icon>
        </button>
      </div>
    }
  `,
  styles: `
    :host {
      position: relative;
      display: block;
      overflow: hidden;
      border-radius: 16px;
      background: #202124;
      color: #fff;
      aspect-ratio: 16 / 9;
    }
    .video {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
    /* Mirror: a selfie view feels natural. Display only: the other person sees you unmirrored. */
    .mirrored {
      transform: scaleX(-1);
    }
    .hidden {
      visibility: hidden;
    }
    .placeholder {
      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      mat-icon {
        font-size: 48px;
        width: 48px;
        height: 48px;
        opacity: 0.7;
      }
    }
    .controls {
      position: absolute;
      inset: auto 0 12px;
      display: flex;
      justify-content: center;
      gap: 16px;
    }
    .toggle.off {
      --mat-fab-small-container-color: var(--mat-sys-error);
      --mat-fab-small-foreground-color: var(--mat-sys-on-error);
    }
  `,
})
export class LocalPreviewComponent {
  protected readonly media = inject(MediaService);
  readonly showControls = input(true);

  /**
   * Only the selfie camera is mirrored. The back camera shows the world as it
   * is, and a mirrored screen share would show backwards text.
   */
  protected readonly mirrored = computed(() => this.media.facingMode() === 'user' && !this.media.sharing());

  private readonly video = viewChild.required<ElementRef<HTMLVideoElement>>('video');

  constructor() {
    // A live MediaStream is attached with `srcObject` (not `src`): there is no
    // URL, the element plays the camera frames directly.
    effect(() => {
      const el = this.video().nativeElement;
      const stream = this.media.screenStream() ?? this.media.localStream();
      if (el.srcObject !== stream) el.srcObject = stream;
    });
  }
}
