import { ChangeDetectionStrategy, Component, inject, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MediaService } from '../../../core/services/media.service';

/**
 * The round buttons at the bottom of the call.
 * Coming later: flip + screen share (M6), chat (M7), snapshot + record (M9).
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
}
