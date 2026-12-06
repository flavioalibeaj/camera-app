import { BreakpointObserver, Breakpoints } from '@angular/cdk/layout';
import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatBadgeModule } from '@angular/material/badge';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { map } from 'rxjs';
import { ChatService } from '../../../core/services/chat.service';
import { MediaService } from '../../../core/services/media.service';
import { RecorderService } from '../../../core/services/recorder.service';

/** The round buttons at the bottom of the call. */
@Component({
  selector: 'app-call-controls',
  imports: [MatBadgeModule, MatButtonModule, MatIconModule, MatTooltipModule],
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

    <!-- Battery saver: lighter video so the phone stays cool. Same label both
         ways; aria-pressed says whether it's on. -->
    <button
      mat-fab
      class="control"
      [class.active]="media.batterySaver()"
      (click)="toggleBatterySaver()"
      aria-label="Battery saver"
      [attr.aria-pressed]="media.batterySaver()"
      [matTooltip]="media.batterySaver() ? 'Battery saver is on (lower video quality)' : 'Battery saver'"
    >
      <mat-icon>battery_saver</mat-icon>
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

    <!-- Snapshot + record: only with someone on the other end. -->
    @if (inCall()) {
      <button mat-fab class="control" (click)="snapshot.emit()" aria-label="Take a snapshot" matTooltip="Snapshot">
        <mat-icon>photo_camera</mat-icon>
      </button>

      <!-- @if (recorder.supported) {
        <button
          mat-fab
          class="control"
          [class.recording]="recorder.recording()"
          (click)="toggleRecording.emit()"
          [attr.aria-label]="recorder.recording() ? 'Stop recording' : 'Start recording'"
          [attr.aria-pressed]="recorder.recording()"
          [matTooltip]="recorder.recording() ? 'Stop recording' : 'Record the call'"
        >
          <mat-icon>{{ recorder.recording() ? 'stop' : 'radio_button_checked' }}</mat-icon>
        </button>
      } -->
    }

    <!-- Chat: only once the data channel is open (there's someone to talk to). -->
    @if (chat.channelOpen()) {
      <button
        mat-fab
        class="control"
        [class.active]="chat.panelOpen()"
        (click)="chat.togglePanel()"
        [matBadge]="chat.unread()"
        [matBadgeHidden]="chat.unread() === 0"
        [attr.aria-label]="chatLabel()"
        [attr.aria-pressed]="chat.panelOpen()"
        matTooltip="Chat"
      >
        <mat-icon>chat</mat-icon>
      </button>
    }

    <button mat-fab class="control hang-up" (click)="hangUp.emit()" aria-label="Hang up" matTooltip="Hang up">
      <mat-icon>call_end</mat-icon>
    </button>
  `,
  styles: `
    :host {
      display: flex;
      flex-wrap: wrap; /* 8 buttons don't fit on one 360px line */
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
    .hang-up,
    .recording {
      --mat-fab-container-color: var(--mat-sys-error);
      --mat-fab-foreground-color: var(--mat-sys-on-error);
    }
  `,
})
export class CallControlsComponent {
  protected readonly media = inject(MediaService);
  protected readonly chat = inject(ChatService);
  protected readonly recorder = inject(RecorderService);
  /** Connected to someone: snapshot and record make sense. */
  readonly inCall = input(false);
  readonly hangUp = output<void>();
  readonly snapshot = output<void>();
  readonly toggleRecording = output<void>();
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
  /** The badge is visual: the count is also spoken, in the label. */
  protected readonly chatLabel = computed(() => {
    if (this.chat.panelOpen()) return 'Close chat';
    const unread = this.chat.unread();
    return unread ? `Open chat (${unread} unread)` : 'Open chat';
  });
  /** Desktop only (spec): phones have no `getDisplayMedia`, and tablets rarely do. */
  protected readonly canShare = computed(() => this.media.canScreenShare && !this.isMobile());

  private readonly snackBar = inject(MatSnackBar);

  /** On a phone the tooltip never shows: the snackbar says what just changed. */
  protected toggleBatterySaver(): void {
    void this.media.toggleBatterySaver();
    const message = this.media.batterySaver()
      ? 'Battery saver on: lower video quality, less heat'
      : 'Battery saver off: full video quality';
    this.snackBar.open(message, undefined, { duration: 3000 });
  }

  protected toggleShare(): void {
    if (this.media.sharing()) void this.media.stopScreenShare();
    else void this.media.startScreenShare();
  }

  protected async flip(): Promise<void> {
    if (!(await this.media.flip())) this.flipFailed.emit();
  }
}
