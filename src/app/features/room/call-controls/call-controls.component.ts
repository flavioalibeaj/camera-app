import { BreakpointObserver, Breakpoints } from '@angular/cdk/layout';
import { ChangeDetectionStrategy, Component, computed, inject, output } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { map } from 'rxjs';
import { MediaService } from '../../../core/services/media.service';

/**
 * The round buttons at the bottom of the call.
 * Coming later: chat (M7), snapshot + record (M9).
 */
@Component({
  selector: 'app-call-controls',
  imports: [MatButtonModule, MatIconModule, MatTooltipModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'toolbar', 'aria-label': 'Call controls' },
  template: `
    <button
      mat-fab
      class="control"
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
      mat-fab
      class="control"
      [class.off]="!media.camEnabled()"
      (click)="media.toggleCamera()"
      [attr.aria-label]="media.camEnabled() ? 'Turn camera off' : 'Turn camera on'"
      [attr.aria-pressed]="!media.camEnabled()"
      [matTooltip]="media.camEnabled() ? 'Turn camera off' : 'Turn camera on'"
    >
      <mat-icon>{{ media.camEnabled() ? 'videocam' : 'videocam_off' }}</mat-icon>
    </button>

    @if (canFlip()) {
      <button
        mat-fab
        class="control"
        (click)="flip()"
        [disabled]="media.switching() || media.sharing()"
        aria-label="Switch camera"
        matTooltip="Switch camera"
      >
        <mat-icon>cameraswitch</mat-icon>
      </button>
    }

    @if (canShare()) {
      <button
        mat-fab
        class="control"
        [class.active]="media.sharing()"
        (click)="toggleShare()"
        [attr.aria-label]="media.sharing() ? 'Stop sharing your screen' : 'Share your screen'"
        [attr.aria-pressed]="media.sharing()"
        [matTooltip]="media.sharing() ? 'Stop sharing' : 'Share screen'"
      >
        <mat-icon>{{ media.sharing() ? 'cancel_presentation' : 'present_to_all' }}</mat-icon>
      </button>
    }

    <button mat-fab class="control hang-up" (click)="hangUp.emit()" aria-label="Hang up" matTooltip="Hang up">
      <mat-icon>call_end</mat-icon>
    </button>
  `,
  styles: `
    :host {
      display: flex;
      justify-content: center;
      gap: 16px;
      padding: 12px 16px calc(12px + env(safe-area-inset-bottom));
    }
    .control {
      --mat-fab-container-color: rgb(60 64 67 / 90%);
      --mat-fab-foreground-color: #fff;
    }
    .active {
      --mat-fab-container-color: var(--mat-sys-primary);
      --mat-fab-foreground-color: var(--mat-sys-on-primary);
    }
    .off {
      --mat-fab-container-color: var(--mat-sys-on-surface-variant);
    }
    /* Material 3 buttons no longer use color="warn": the error colour comes from tokens. */
    .hang-up {
      --mat-fab-container-color: var(--mat-sys-error);
      --mat-fab-foreground-color: var(--mat-sys-on-error);
    }
  `,
})
export class CallControlsComponent {
  protected readonly media = inject(MediaService);
  readonly hangUp = output<void>();
  /** The other camera couldn't be opened (the previous one is back). */
  readonly flipFailed = output<void>();

  /** Phones and tablets: that's where "front/back camera" means something. */
  private readonly isMobile = toSignal(
    inject(BreakpointObserver)
      .observe([Breakpoints.Handset, Breakpoints.Tablet])
      .pipe(map((r) => r.matches)),
    { initialValue: false },
  );
  /**
   * Flip needs two cameras AND a phone/tablet. Desktop webcams don't say
   * whether they face "front" or "back", so `facingMode` can't pick between them.
   */
  protected readonly canFlip = computed(() => this.isMobile() && this.media.hasMultipleCameras());
  /** Desktop only (spec): phones have no `getDisplayMedia`, and tablets rarely do. */
  protected readonly canShare = computed(() => this.media.canScreenShare && !this.isMobile());

  protected toggleShare(): void {
    if (this.media.sharing()) void this.media.stopScreenShare();
    else void this.media.startScreenShare();
  }

  protected async flip(): Promise<void> {
    if (!(await this.media.flip())) this.flipFailed.emit();
  }
}
