import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { Router } from '@angular/router';
import { CallService, CallState } from '../../core/services/call.service';
import { PeerConnectionService } from '../../core/services/peer-connection.service';
import { readStoredName } from '../../core/utils/display-name.util';
import { LocalPreviewComponent } from '../../shared/local-preview/local-preview.component';

const STATE_LABELS: Record<CallState, string> = {
  idle: 'Starting…',
  'getting-media': 'Waiting for camera and microphone…',
  waiting: 'Waiting for someone to join. Open this page’s link in another tab.',
  connecting: 'Connecting…',
  'in-call': 'Connected',
  reconnecting: 'Reconnecting…',
  'room-full': 'This room is full (2 people max).',
  'peer-left': 'The other person left.',
  ended: 'Call ended.',
  error: 'Could not start your camera or microphone.',
};

/**
 * Milestone 3: a bare but working call between two tabs.
 * (The proper room UI, with waiting card and controls bar, is Milestone 4.)
 */
@Component({
  selector: 'app-room',
  imports: [MatButtonModule, MatIconModule, LocalPreviewComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!--
      The REMOTE video is NOT muted: we want to hear the other person.
      Browsers block autoplay with sound until the user has interacted with
      the page, so if play() is refused we show a button to start it.
    -->
    <video #remote class="remote" autoplay playsinline aria-label="The other person's video"></video>

    <div class="status" role="status">
      <strong>{{ label() }}</strong>
      @if (call.peerName(); as peerName) {
        <span>· with {{ peerName }}</span>
      }
      <div class="debug">
        connection: {{ peer.connectionState() }} · ice: {{ peer.iceConnectionState() }} · signaling:
        {{ peer.signalingState() }}
      </div>
    </div>

    @if (needsClick()) {
      <button mat-flat-button class="unblock" (click)="playRemote()">
        <mat-icon>volume_up</mat-icon> Click to start audio
      </button>
    }

    <app-local-preview class="local" />

    <button mat-flat-button class="hang-up" (click)="hangUp()" aria-label="Hang up">
      <mat-icon>call_end</mat-icon> Hang up
    </button>
  `,
  styles: `
    :host {
      position: relative;
      display: block;
      flex: 1;
      min-height: 0;
      background: #000;
      color: #fff;
      overflow: hidden;
    }
    .remote {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: contain;
    }
    .status {
      position: absolute;
      top: 8px;
      left: 8px;
      right: 8px;
      padding: 8px 12px;
      border-radius: 8px;
      background: rgb(0 0 0 / 55%);
      font: var(--mat-sys-body-medium);
    }
    .debug {
      opacity: 0.75;
      font: var(--mat-sys-body-small);
    }
    .local {
      position: absolute;
      right: 12px;
      bottom: 80px;
      width: min(30%, 240px);
      border-radius: 12px;
    }
    .unblock {
      position: absolute;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%);
    }
    .hang-up {
      position: absolute;
      bottom: 16px;
      left: 50%;
      transform: translateX(-50%);
      --mat-button-filled-container-color: var(--mat-sys-error);
      --mat-button-filled-label-text-color: var(--mat-sys-on-error);
    }
  `,
})
export class RoomComponent implements OnInit {
  protected readonly call = inject(CallService);
  protected readonly peer = inject(PeerConnectionService);
  private readonly router = inject(Router);

  /** From the URL `/room/:id` (bound by `withComponentInputBinding()`). */
  readonly id = input.required<string>();

  private readonly remote = viewChild.required<ElementRef<HTMLVideoElement>>('remote');
  protected readonly needsClick = signal(false);
  protected readonly label = computed(() => STATE_LABELS[this.call.state()]);

  constructor() {
    // When the other person's stream arrives (pc.ontrack), show it.
    effect(() => {
      const el = this.remote().nativeElement;
      const stream = this.peer.remoteStream();
      if (el.srcObject === stream) return;
      el.srcObject = stream;
      if (stream) void this.playRemote();
    });

    // Leaving the page any other way (back button, nav link) also hangs up.
    inject(DestroyRef).onDestroy(() => {
      if (this.call.state() !== 'ended') this.call.hangUp();
    });
  }

  ngOnInit(): void {
    // Opened the link directly without a name? Use a placeholder for now
    // (Milestone 4 sends nameless visitors to the lobby first).
    void this.call.start(this.id(), readStoredName() || 'Guest');
  }

  protected async playRemote(): Promise<void> {
    try {
      await this.remote().nativeElement.play();
      this.needsClick.set(false);
    } catch {
      // NotAllowedError: autoplay with sound was blocked until the user clicks.
      this.needsClick.set(true);
    }
  }

  protected hangUp(): void {
    this.call.hangUp();
    void this.router.navigate(['/call']);
  }
}
