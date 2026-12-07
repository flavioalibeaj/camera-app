import { BreakpointObserver } from '@angular/cdk/layout';
import { computed, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatSnackBar } from '@angular/material/snack-bar';
import { provideRouter, Router } from '@angular/router';
import { of, Subject } from 'rxjs';
import { CameraError } from '../../core/services/camera.service';
import { CallNotice, CallService, CallState } from '../../core/services/call.service';
import { ChatEntry, ChatService } from '../../core/services/chat.service';
import type { RemoteMediaState } from '../../core/models/data-message';
import { MediaService } from '../../core/services/media.service';
import { PeerConnectionService } from '../../core/services/peer-connection.service';
import { RecorderService } from '../../core/services/recorder.service';
import { RemoteStateService } from '../../core/services/remote-state.service';
import { WakeLockService } from '../../core/services/wake-lock.service';
import { NAME_STORAGE_KEY } from '../../core/utils/display-name.util';
import { CHAT_FULL_WIDTH_QUERY, CONTROLS_HIDE_DELAY_MS, RoomComponent } from './room.component';

class FakeCall {
  state = signal<CallState>('idle');
  peerName = signal<string | null>(null);
  notices$ = new Subject<CallNotice>();
  start = vi.fn(async () => undefined);
  hangUp = vi.fn(() => this.state.set('ended'));
}

class FakePeer {
  remoteStream = signal<MediaStream | null>(null);
  stats = signal(null);
  hasTurn = false;
  forceRelay = signal(false);
}

class FakeMedia {
  localStream = signal<MediaStream | null>(null);
  micEnabled = signal(true);
  camEnabled = signal(true);
  batterySaver = signal(false);
  toggleBatterySaver = vi.fn(async () => this.batterySaver.update((v) => !v));
  starting = signal(false);
  error = signal<CameraError | null>(null);
  hasAudio = computed(() => true);
  facingMode = signal<'user' | 'environment'>('user');
  screenStream = signal<MediaStream | null>(null);
  sharing = computed(() => this.screenStream() !== null);
  hasMultipleCameras = signal(false);
  switching = signal(false);
  toggleMic = vi.fn();
  toggleCamera = vi.fn();
}

class FakeChat {
  messages = signal<ChatEntry[]>([]);
  unread = signal(0);
  panelOpen = signal(false);
  channelOpen = signal(false);
  remoteTyping = signal(false);
  received$ = new Subject<ChatEntry>();
  openPanel = vi.fn(() => this.panelOpen.set(true));
  send = vi.fn(() => true);
  notifyTyping = vi.fn();
  closePanel = vi.fn(() => this.panelOpen.set(false));
  togglePanel = vi.fn(() => this.panelOpen.update((v) => !v));
}

class FakeRecorder {
  supported = true;
  recording = signal(false);
  seconds = signal(0);
  takeSnapshot = vi.fn(async () => ({ id: 'p1', type: 'photo' }));
  start = vi.fn(async () => this.recording.set(true));
  stop = vi.fn(async () => {
    if (!this.recording()) return null;
    this.recording.set(false);
    return { id: 'v1', type: 'video' };
  });
}

describe('RoomComponent', () => {
  let fixture: ComponentFixture<RoomComponent>;
  let call: FakeCall;
  let media: FakeMedia;
  let chat: FakeChat;
  let remoteState: { state: ReturnType<typeof signal<RemoteMediaState | null>> };
  let recorder: FakeRecorder;
  let snack: { open: ReturnType<typeof vi.fn> };
  let navigate: ReturnType<typeof vi.spyOn>;
  let wakeLock: { acquire: ReturnType<typeof vi.fn>; release: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    localStorage.clear();
    localStorage.setItem(NAME_STORAGE_KEY, 'Alice');
    call = new FakeCall();
    media = new FakeMedia();
    chat = new FakeChat();
    remoteState = { state: signal<RemoteMediaState | null>(null) };
    recorder = new FakeRecorder();
    snack = { open: vi.fn(() => ({ onAction: () => new Subject<void>() })) };
    wakeLock = { acquire: vi.fn(async () => undefined), release: vi.fn(async () => undefined) };
    await TestBed.configureTestingModule({
      imports: [RoomComponent],
      providers: [
        provideRouter([]),
        { provide: CallService, useValue: call },
        { provide: PeerConnectionService, useClass: FakePeer },
        { provide: MediaService, useValue: media },
        { provide: ChatService, useValue: chat },
        { provide: RemoteStateService, useValue: remoteState },
        { provide: RecorderService, useValue: recorder },
        { provide: MatSnackBar, useValue: snack },
        { provide: WakeLockService, useValue: wakeLock },
      ],
    }).compileComponents();
    navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  });

  afterEach(() => {
    localStorage.clear();
    vi.useRealTimers();
  });

  function create(id = 'abc-defg-hij'): void {
    fixture = TestBed.createComponent(RoomComponent);
    fixture.componentRef.setInput('id', id);
    fixture.detectChanges();
  }

  function setState(state: CallState): void {
    call.state.set(state);
    fixture.detectChanges();
  }

  const el = () => fixture.nativeElement as HTMLElement;
  const q = (selector: string) => el().querySelector(selector);

  it('starts the call with the room id and the remembered name', () => {
    create();
    expect(call.start).toHaveBeenCalledWith('abc-defg-hij', 'Alice');
  });

  it('shows the waiting card with the room link while waiting', () => {
    create();
    setState('waiting');

    expect(q('app-waiting-card')).toBeTruthy();
    expect((q('app-waiting-card input') as HTMLInputElement).value).toBe(`${location.origin}/room/abc-defg-hij`);
    expect(q('app-call-controls')).toBeTruthy(); // can mute / hang up while waiting
  });

  it('shows the controls and your PiP tile in a call, without the waiting card', () => {
    create();
    call.peerName.set('Bob');
    setState('in-call');

    expect(q('app-call-controls')).toBeTruthy();
    expect(q('app-local-preview.pip')).toBeTruthy();
    expect(q('app-waiting-card')).toBeNull();
    expect(q('.pill')?.textContent).toContain('Bob');
    expect(q('video.remote')?.classList).not.toContain('hidden');
  });

  it('shows "Starting your camera…" only before joining', () => {
    create();
    const starting = () => el().textContent?.includes('Starting your camera');

    setState('getting-media');
    expect(starting()).toBe(true);

    // Every other state must NOT show it (regression: in-call used to fall into @default).
    for (const state of ['waiting', 'connecting', 'in-call', 'reconnecting', 'peer-left', 'room-full', 'error', 'ended'] as const) {
      setState(state);
      expect(starting(), state).toBe(false);
    }
  });

  it('opens the chat panel from the chat button', async () => {
    create();
    chat.channelOpen.set(true);
    setState('in-call');
    expect(q('mat-sidenav')?.classList).not.toContain('mat-drawer-opened');

    (q('[aria-label="Open chat"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(chat.togglePanel).toHaveBeenCalled();
    expect(q('mat-sidenav')?.classList).toContain('mat-drawer-opened');
    expect(q('mat-sidenav app-chat-panel')).toBeTruthy();
  });

  describe('their video while the chat is open', () => {
    /** Pretend the screen is phone-narrow (the chat covers everything) or not. */
    function screen(narrow: boolean): void {
      vi.spyOn(TestBed.inject(BreakpointObserver), 'observe').mockImplementation((query) =>
        of({ matches: narrow && query === CHAT_FULL_WIDTH_QUERY, breakpoints: {} }),
      );
    }

    function openChat(): void {
      create();
      call.peerName.set('Bob');
      setState('in-call');
      chat.panelOpen.set(true);
      fixture.detectChanges();
    }

    const mini = () => q('mat-sidenav .mini') as HTMLButtonElement | null;

    it('phone: floats over the chat, and a tap goes back to the call', () => {
      screen(true);
      openChat();

      expect(mini()).toBeTruthy();
      const video = mini()!.querySelector('video')!;
      expect(video.muted).toBe(true); // the big video plays the audio
      expect(mini()!.getAttribute('aria-label')).toBe('Back to the video call with Bob');

      mini()!.click();
      expect(chat.closePanel).toHaveBeenCalled();
      fixture.detectChanges();
      expect(mini()).toBeNull();
    });

    it('phone: shows their initial when their camera is off', () => {
      screen(true);
      openChat();
      remoteState.state.set({ mic: true, cam: false, screen: false, recording: false });
      fixture.detectChanges();

      expect(mini()!.querySelector('video')).toBeNull();
      expect(mini()!.textContent).toContain('B');
    });

    it('wide screen: not needed, the video stays visible beside the chat', () => {
      screen(false);
      openChat();
      expect(mini()).toBeNull();
    });
  });

  describe("the other person's state (from the data channel)", () => {
    beforeEach(() => {
      create();
      call.peerName.set('Bob');
      setState('in-call');
    });

    function remote(state: RemoteMediaState | null): void {
      remoteState.state.set(state);
      fixture.detectChanges();
    }

    it('nothing is shown until they tell us', () => {
      expect(q('[aria-label="Bob is muted"]')).toBeNull();
      expect(q('.cam-off')).toBeNull();
    });

    it('shows a mic-off icon when they are muted', () => {
      remote({ mic: false, cam: true, screen: false, recording: false });
      expect(q('.pill [aria-label="Bob is muted"]')?.textContent).toContain('mic_off');

      remote({ mic: true, cam: true, screen: false, recording: false });
      expect(q('[aria-label="Bob is muted"]')).toBeNull();
    });

    it('shows their initial instead of a black picture when their camera is off', () => {
      remote({ mic: true, cam: false, screen: false, recording: false });
      expect(q('.cam-off')?.textContent).toContain('Bob turned the camera off');
      expect(q('.cam-off .avatar')?.textContent?.trim()).toBe('B');
    });

    it('shows a shared screen whole (contain), never cropped', () => {
      expect(q('video.remote')?.classList).not.toContain('screen');
      remote({ mic: true, cam: false, screen: true, recording: false });

      expect(q('video.remote')?.classList).toContain('screen');
      expect(q('.cam-off')).toBeNull(); // the screen IS their video
    });
  });

  describe('snapshot and recording', () => {
    beforeEach(() => {
      create();
      call.peerName.set('Bob');
      setState('in-call');
    });

    const button = (label: string) => q(`[aria-label="${label}"]`) as HTMLButtonElement;

    it('a snapshot is saved, with a snackbar', async () => {
      button('Take a snapshot').click();
      await fixture.whenStable();

      expect(recorder.takeSnapshot).toHaveBeenCalled();
      expect(snack.open).toHaveBeenCalledWith('Snapshot saved', 'View', expect.anything());
    });

    it('a failed snapshot says so', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      recorder.takeSnapshot.mockRejectedValueOnce(new Error('nope'));
      button('Take a snapshot').click();
      await fixture.whenStable();

      expect(snack.open).toHaveBeenCalledWith("Couldn't take a snapshot", undefined, expect.anything());
    });

    it('record shows a REC chip with the time, and stop saves the recording', async () => {
      button('Start recording').click();
      await fixture.whenStable();
      recorder.seconds.set(42);
      fixture.detectChanges();

      expect(q('.rec')?.textContent).toContain('REC 00:42');
      expect(q('.rec')?.getAttribute('role')).toBe('status');

      button('Stop recording').click();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(recorder.stop).toHaveBeenCalled();
      expect(snack.open).toHaveBeenCalledWith('Recording saved', 'View', expect.anything());
      expect(q('.rec')).toBeNull();
    });

    it('hanging up mid-recording still saves it', async () => {
      await recorder.start();
      fixture.detectChanges();
      button('Hang up').click();
      await fixture.whenStable();

      expect(recorder.stop).toHaveBeenCalled();
      expect(snack.open).toHaveBeenCalledWith('Recording saved', 'View', expect.anything());
    });

    it('the recording is saved when the other person leaves', async () => {
      await recorder.start();
      setState('peer-left');
      TestBed.tick();
      await fixture.whenStable();

      expect(recorder.stop).toHaveBeenCalled();
    });

    it('shows when the OTHER person is recording', () => {
      remoteState.state.set({ mic: true, cam: true, screen: false, recording: true });
      fixture.detectChanges();
      expect(q('.rec')?.textContent).toContain('Bob is recording this call');

      remoteState.state.set({ mic: true, cam: true, screen: false, recording: false });
      fixture.detectChanges();
      expect(q('.rec')).toBeNull();
    });
  });

  it('shows the connection status chip during a call only', () => {
    create();
    setState('waiting');
    expect(q('app-connection-status')).toBeNull();

    setState('connecting');
    expect(q('app-connection-status')?.textContent).toContain('Connecting…');
    setState('in-call');
    expect(q('app-connection-status')?.textContent).toContain('Connected');
  });

  it('shows who left, then the waiting card again', () => {
    create();
    call.peerName.set('Bob');
    setState('peer-left');
    expect(el().textContent).toContain('Bob left');

    setState('waiting');
    expect(q('app-waiting-card')).toBeTruthy();
  });

  it('Hang up hangs up and returns to the lobby with the room pre-filled', () => {
    create();
    setState('in-call');
    (q('[aria-label="Hang up"]') as HTMLButtonElement).click();

    expect(call.hangUp).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith(['/call'], { queryParams: { code: 'abc-defg-hij' } });
  });

  it('room-full shows a card with Back to lobby (and no controls)', () => {
    create();
    setState('room-full');

    expect(el().textContent).toContain('This room is full');
    expect(q('app-call-controls')).toBeNull();
    [...el().querySelectorAll('button')].find((b) => b.textContent?.includes('Back to lobby'))!.click();
    expect(navigate).toHaveBeenCalledWith(['/call']);
  });

  it('a camera error shows the permission card, and Retry restarts the call', () => {
    create();
    media.error.set('permission-denied');
    setState('error');

    expect(q('app-permission-card')?.textContent).toContain('Camera access is blocked');
    [...el().querySelectorAll('app-permission-card button')][0]!.dispatchEvent(new Event('click'));
    expect(call.start).toHaveBeenCalledTimes(2);
  });

  it('an invalid room id explains the problem and never starts a call', () => {
    create('NOT VALID!');

    expect(el().textContent).toContain("That's not a valid room link");
    expect(call.start).not.toHaveBeenCalled();
    fixture.destroy();
    expect(call.hangUp).not.toHaveBeenCalled();
  });

  it('a visitor without a name is sent to the lobby with the code filled in', () => {
    localStorage.clear();
    create();

    expect(call.start).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith(['/call'], { queryParams: { code: 'abc-defg-hij' }, replaceUrl: true });
    fixture.destroy();
    expect(call.hangUp).not.toHaveBeenCalled();
  });

  it('turns joined/left notices into snackbars', () => {
    create();
    call.notices$.next({ kind: 'peer-joined', name: 'Bob' });
    call.notices$.next({ kind: 'peer-left', name: 'Bob' });

    expect(snack.open).toHaveBeenNthCalledWith(1, 'Bob joined', undefined, expect.anything());
    expect(snack.open).toHaveBeenNthCalledWith(2, 'Bob left', undefined, expect.anything());
  });

  it('keeps the screen awake while in the room, and lets it sleep afterwards', () => {
    create();
    setState('waiting');
    TestBed.tick();
    expect(wakeLock.acquire).toHaveBeenCalled();

    setState('room-full');
    TestBed.tick();
    expect(wakeLock.release).toHaveBeenCalled();

    wakeLock.release.mockClear();
    setState('in-call');
    TestBed.tick();
    fixture.destroy();
    expect(wakeLock.release).toHaveBeenCalled();
  });

  it('leaving the page hangs up once', () => {
    create();
    setState('in-call');
    fixture.destroy();
    expect(call.hangUp).toHaveBeenCalledTimes(1);
  });

  it('on desktop the controls fade after 3 s in a call and come back on mouse movement', () => {
    vi.useFakeTimers();
    create();
    setState('in-call');
    TestBed.tick(); // let the auto-hide effect run
    const controls = () => q('app-call-controls')!;
    expect(controls().classList).not.toContain('faded');

    vi.advanceTimersByTime(CONTROLS_HIDE_DELAY_MS);
    fixture.detectChanges();
    expect(controls().classList).toContain('faded');

    el().dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    fixture.detectChanges();
    expect(controls().classList).not.toContain('faded');
  });

  it('never hides the controls while waiting', () => {
    vi.useFakeTimers();
    create();
    setState('waiting');
    TestBed.tick();
    vi.advanceTimersByTime(CONTROLS_HIDE_DELAY_MS * 2);
    fixture.detectChanges();

    expect(q('app-call-controls')!.classList).not.toContain('faded');
  });
});
