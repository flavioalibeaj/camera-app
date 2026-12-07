import { BreakpointObserver, Breakpoints } from '@angular/cdk/layout';
import { CdkDrag } from '@angular/cdk/drag-drop';
import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  HostListener,
  inject,
  input,
  OnInit,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSidenavModule } from '@angular/material/sidenav';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router } from '@angular/router';
import { map } from 'rxjs';
import { CallService, CallState } from '../../core/services/call.service';
import { ChatService } from '../../core/services/chat.service';
import { RemoteStateService } from '../../core/services/remote-state.service';
import { MediaService } from '../../core/services/media.service';
import { PeerConnectionService } from '../../core/services/peer-connection.service';
import { RecorderService } from '../../core/services/recorder.service';
import { WakeLockService } from '../../core/services/wake-lock.service';
import { readStoredName } from '../../core/utils/display-name.util';
import { formatDuration } from '../../core/utils/format.util';
import { parseRoomCode } from '../../core/utils/room-id.util';
import { LocalPreviewComponent } from '../../shared/local-preview/local-preview.component';
import { PermissionCardComponent } from '../../shared/permission-card/permission-card.component';
import { CallControlsComponent } from './call-controls/call-controls.component';
import { ChatPanelComponent } from './chat-panel/chat-panel.component';
import { ChatToastsComponent } from './chat-toasts/chat-toasts.component';
import { ConnectionStatusComponent } from './connection-status/connection-status.component';
import { WaitingCardComponent } from './waiting-card/waiting-card.component';

/** States in which you are "in the room" and the call UI is shown. */
const LIVE_STATES: ReadonlySet<CallState> = new Set(['waiting', 'connecting', 'in-call', 'reconnecting', 'peer-left']);
/** Desktop: hide the controls after this long without mouse/keyboard activity. */
export const CONTROLS_HIDE_DELAY_MS = 3000;
/** Must match the width where `.chat-nav` goes full screen (room.component.scss). */
export const CHAT_FULL_WIDTH_QUERY = '(max-width: 599px)';

@Component({
  selector: 'app-room',
  imports: [
    CdkDrag,
    NgTemplateOutlet,
    MatButtonModule,
    MatCardModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatSidenavModule,
    LocalPreviewComponent,
    PermissionCardComponent,
    CallControlsComponent,
    ChatPanelComponent,
    ChatToastsComponent,
    ConnectionStatusComponent,
    WaitingCardComponent,
  ],
  templateUrl: './room.component.html',
  styleUrl: './room.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RoomComponent implements OnInit {
  protected readonly call = inject(CallService);
  protected readonly peer = inject(PeerConnectionService);
  protected readonly media = inject(MediaService);
  protected readonly chat = inject(ChatService);
  private readonly remoteState = inject(RemoteStateService);
  protected readonly recorder = inject(RecorderService);
  private readonly router = inject(Router);
  private readonly snackBar = inject(MatSnackBar);
  private readonly wakeLock = inject(WakeLockService);

  /** From the URL `/room/:id` (bound by `withComponentInputBinding()`). */
  readonly id = input.required<string>();

  /** The validated room ID, or null for a broken link. */
  protected readonly roomId = computed(() => parseRoomCode(this.id()));
  protected readonly link = computed(() => `${location.origin}/room/${this.roomId()}`);
  protected readonly live = computed(() => LIVE_STATES.has(this.call.state()));
  protected readonly showStatus = computed(() => ['connecting', 'in-call', 'reconnecting'].includes(this.call.state()));
  protected readonly showRemote = computed(() => ['in-call', 'reconnecting'].includes(this.call.state()));
  protected readonly peerLabel = computed(() => this.call.peerName() ?? 'The other person');
  protected readonly peerInitial = computed(() => (this.call.peerName()?.trim()[0] ?? '?').toUpperCase());
  /** The other person's state, sent over the data channel (null until they tell us). */
  protected readonly remoteMicOff = computed(() => this.remoteState.state()?.mic === false);
  protected readonly remoteCamOff = computed(() => {
    const remote = this.remoteState.state();
    return this.showRemote() && remote?.cam === false && !remote.screen;
  });
  /** A shared screen must never be cropped: show it whole, even on a phone. */
  protected readonly remoteSharing = computed(() => this.remoteState.state()?.screen === true);
  /** "REC 00:42" */
  protected readonly recTime = computed(() => formatDuration(this.recorder.seconds()));
  /** They told us (data channel) that they are recording this call. */
  protected readonly remoteRecording = computed(() => this.showRemote() && this.remoteState.state()?.recording === true);
  protected readonly needsClick = signal(false);
  protected readonly controlsVisible = signal(true);

  private readonly remote = viewChild.required<ElementRef<HTMLVideoElement>>('remote');
  private readonly controls = viewChild('controls', { read: ElementRef });
  protected readonly isHandset = toSignal(
    inject(BreakpointObserver)
      .observe(Breakpoints.Handset)
      .pipe(map((r) => r.matches)),
    { initialValue: false },
  );
  /** Narrow screens: the open chat covers the whole video. */
  private readonly chatFullWidth = toSignal(
    inject(BreakpointObserver)
      .observe(CHAT_FULL_WIDTH_QUERY)
      .pipe(map((r) => r.matches)),
    { initialValue: false },
  );
  /**
   * The chat hides the call on a phone, so (like WhatsApp) the other person's
   * video keeps playing in a small floating window over the chat.
   */
  protected readonly showMini = computed(() => this.chat.panelOpen() && this.showRemote() && this.chatFullWidth());
  /** A drag ends with a click; that one mustn't close the chat. */
  private miniDragged = false;

  /** Desktop + connected: the controls fade out when you stop moving the mouse. */
  private readonly autoHide = computed(() => this.call.state() === 'in-call' && !this.isHandset());

  protected miniDragStarted(): void {
    this.miniDragged = true;
  }

  /** Tap the mini video: back to the call. */
  protected miniClicked(): void {
    if (this.miniDragged) {
      this.miniDragged = false;
      return;
    }
    this.chat.closePanel();
  }

  private started = false;
  private hideTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    // When the other person's stream arrives (pc.ontrack), show it.
    effect(() => {
      const el = this.remote().nativeElement;
      const stream = this.peer.remoteStream();
      if (el.srcObject === stream) return;
      el.srcObject = stream;
      if (stream) void this.playRemote();
    });

    // Entering / leaving "in-call" (re)starts the auto-hide timer.
    effect(() => {
      this.autoHide();
      untracked(() => this.revealControls());
    });

    // Keep the phone screen on while you're in the room (a sleeping phone
    // pauses its camera). Released when the call ends or the room is left.
    effect(() => {
      if (this.live()) void this.wakeLock.acquire();
      else void this.wakeLock.release();
    });

    // They left (or the call dropped for good): keep what was recorded.
    effect(() => {
      if (!this.showRemote() && untracked(this.recorder.recording)) void this.stopRecording();
    });

    this.call.notices$.pipe(takeUntilDestroyed()).subscribe((n) => {
      this.snackBar.open(n.kind === 'peer-joined' ? `${n.name} joined` : `${n.name} left`, undefined, { duration: 3000 });
    });

    inject(DestroyRef).onDestroy(() => {
      this.clearHideTimer();
      void this.wakeLock.release();
      // Leaving mid-recording still saves the clip.
      if (this.recorder.recording()) void this.stopRecording();
      // Back button, nav link, closed route…: leaving the page hangs up.
      if (this.started && this.call.state() !== 'ended') this.call.hangUp();
    });
  }

  ngOnInit(): void {
    const roomId = this.roomId();
    if (!roomId) return; // broken link: the template explains it

    const name = readStoredName();
    if (!name) {
      // The other person should see a real name, so ask for one first.
      // The lobby pre-fills this room's code.
      void this.router.navigate(['/call'], { queryParams: { code: roomId }, replaceUrl: true });
      return;
    }
    this.started = true;
    void this.call.start(roomId, name);
  }

  protected hangUp(): void {
    if (this.recorder.recording()) void this.stopRecording();
    this.call.hangUp();
    // Back to the lobby with this room pre-filled: rejoining is one click.
    void this.router.navigate(['/call'], { queryParams: { code: this.roomId() } });
  }

  protected flipFailed(): void {
    this.snackBar.open("Couldn't switch camera", undefined, { duration: 3000 });
  }

  protected async snapshot(): Promise<void> {
    try {
      await this.recorder.takeSnapshot();
      this.saved('Snapshot saved');
    } catch (err) {
      console.warn('Snapshot failed', err);
      this.snackBar.open("Couldn't take a snapshot", undefined, { duration: 3000 });
    }
  }

  protected async toggleRecording(): Promise<void> {
    if (this.recorder.recording()) {
      await this.stopRecording();
      return;
    }
    try {
      await this.recorder.start();
    } catch (err) {
      console.warn('Recording failed to start', err);
      this.snackBar.open("Couldn't start recording", undefined, { duration: 3000 });
    }
  }

  /**
   * Stops and saves. The snackbar service lives as long as the app, so this
   * still reports "Recording saved" after the room is gone (hang-up).
   */
  private async stopRecording(): Promise<void> {
    try {
      if (await this.recorder.stop()) this.saved('Recording saved');
    } catch (err) {
      console.warn('Saving the recording failed', err);
      this.snackBar.open('Could not save. Storage may be full.', 'OK', { duration: 5000 });
    }
  }

  private saved(message: string): void {
    this.snackBar
      .open(message, 'View', { duration: 4000 })
      .onAction()
      .subscribe(() => void this.router.navigate(['/gallery']));
  }

  protected retry(): void {
    const roomId = this.roomId();
    if (roomId) void this.call.start(roomId, readStoredName());
  }

  protected backToLobby(): void {
    void this.router.navigate(['/call']);
  }

  protected async playRemote(): Promise<void> {
    try {
      await this.remote().nativeElement.play();
      this.needsClick.set(false);
    } catch {
      // NotAllowedError: autoplay with sound is blocked until the user clicks.
      this.needsClick.set(true);
    }
  }

  /** Any activity shows the controls again and restarts the 3 s timer. */
  @HostListener('mousemove')
  @HostListener('touchstart')
  @HostListener('keydown')
  @HostListener('focusin')
  protected revealControls(): void {
    this.controlsVisible.set(true);
    this.clearHideTimer();
    if (!this.autoHide()) return;
    this.hideTimer = setTimeout(() => {
      this.hideTimer = null;
      // Never hide the buttons from someone using the keyboard on them.
      const focusInside = this.controls()?.nativeElement.contains(document.activeElement);
      if (!focusInside) this.controlsVisible.set(false);
    }, CONTROLS_HIDE_DELAY_MS);
  }

  private clearHideTimer(): void {
    if (this.hideTimer) clearTimeout(this.hideTimer);
    this.hideTimer = null;
  }
}
