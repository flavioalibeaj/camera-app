import { BreakpointObserver } from '@angular/cdk/layout';
import { computed, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BehaviorSubject, map } from 'rxjs';
import { ChatService } from '../../../core/services/chat.service';
import { MediaService } from '../../../core/services/media.service';
import { RecorderService } from '../../../core/services/recorder.service';
import { CallControlsComponent } from './call-controls.component';

class FakeMedia {
  micEnabled = signal(true);
  camEnabled = signal(true);
  batterySaver = signal(false);
  toggleBatterySaver = vi.fn(async () => this.batterySaver.update((v) => !v));
  hasAudio = computed(() => true);
  toggleMic = vi.fn(() => this.micEnabled.update((v) => !v));
  toggleCamera = vi.fn(() => this.camEnabled.update((v) => !v));
  hasMultipleCameras = signal(false);
  switching = signal(false);
  flip = vi.fn(async () => true);
  canScreenShare = false;
  screenStream = signal<MediaStream | null>(null);
  sharing = computed(() => this.screenStream() !== null);
  startScreenShare = vi.fn(async () => {
    this.screenStream.set({} as MediaStream);
    return true;
  });
  stopScreenShare = vi.fn(async () => this.screenStream.set(null));
}

class FakeChat {
  channelOpen = signal(false);
  panelOpen = signal(false);
  unread = signal(0);
  togglePanel = vi.fn(() => this.panelOpen.update((v) => !v));
}

class FakeRecorder {
  supported = true;
  recording = signal(false);
}

describe('CallControlsComponent', () => {
  let fixture: ComponentFixture<CallControlsComponent>;
  let media: FakeMedia;
  let mobile: BehaviorSubject<boolean>;
  let chat: FakeChat;
  let recorder: FakeRecorder;

  beforeEach(async () => {
    media = new FakeMedia();
    mobile = new BehaviorSubject(false);
    chat = new FakeChat();
    recorder = new FakeRecorder();
    await TestBed.configureTestingModule({
      imports: [CallControlsComponent],
      providers: [
        { provide: MediaService, useValue: media },
        { provide: ChatService, useValue: chat },
        { provide: RecorderService, useValue: recorder },
        { provide: BreakpointObserver, useValue: { observe: () => mobile.pipe(map((matches) => ({ matches }))) } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(CallControlsComponent);
    fixture.detectChanges();
  });

  const byLabel = (label: string) =>
    (fixture.nativeElement as HTMLElement).querySelector(`[aria-label="${label}"]`) as HTMLButtonElement | null;

  it('every button has an aria-label', () => {
    const buttons = [...(fixture.nativeElement as HTMLElement).querySelectorAll('button')];
    expect(buttons).toHaveLength(4); // mic, camera, battery saver, hang up
    expect(buttons.every((b) => !!b.getAttribute('aria-label'))).toBe(true);
  });

  it('battery saver toggles, shows its state, and says what changed', () => {
    const button = byLabel('Battery saver')!;
    expect(button.getAttribute('aria-pressed')).toBe('false');

    button.click();
    fixture.detectChanges();

    expect(media.toggleBatterySaver).toHaveBeenCalledTimes(1);
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(button.classList).toContain('active');
    expect(document.body.textContent).toContain('Battery saver on');
  });

  describe('snapshot and record', () => {
    function inCall(): void {
      fixture.componentRef.setInput('inCall', true);
      fixture.detectChanges();
    }

    it('are only shown in a call', () => {
      expect(byLabel('Take a snapshot')).toBeNull();
      expect(byLabel('Start recording')).toBeNull();
      inCall();
      expect(byLabel('Take a snapshot')).toBeTruthy();
      expect(byLabel('Start recording')).toBeTruthy();
    });

    it('record is hidden where the browser cannot record', () => {
      recorder.supported = false;
      fixture = TestBed.createComponent(CallControlsComponent);
      inCall();
      expect(byLabel('Take a snapshot')).toBeTruthy();
      expect(byLabel('Start recording')).toBeNull();
    });

    it('emit snapshot / toggleRecording, and the record button shows the state', () => {
      inCall();
      const snapshot = vi.fn();
      const toggle = vi.fn();
      fixture.componentInstance.snapshot.subscribe(snapshot);
      fixture.componentInstance.toggleRecording.subscribe(toggle);

      byLabel('Take a snapshot')!.click();
      byLabel('Start recording')!.click();
      expect(snapshot).toHaveBeenCalledTimes(1);
      expect(toggle).toHaveBeenCalledTimes(1);

      recorder.recording.set(true);
      fixture.detectChanges();
      const stop = byLabel('Stop recording')!;
      expect(stop.textContent).toContain('stop');
      expect(stop.getAttribute('aria-pressed')).toBe('true');
    });
  });

  it('mute toggles the microphone and flips icon + label', () => {
    byLabel('Mute microphone')!.click();
    fixture.detectChanges();

    expect(media.toggleMic).toHaveBeenCalled();
    const unmute = byLabel('Unmute microphone')!;
    expect(unmute.textContent).toContain('mic_off');
    expect(unmute.getAttribute('aria-pressed')).toBe('true');
  });

  it('camera toggles video and flips icon + label', () => {
    byLabel('Turn camera off')!.click();
    fixture.detectChanges();

    expect(media.toggleCamera).toHaveBeenCalled();
    expect(byLabel('Turn camera on')!.textContent).toContain('videocam_off');
  });

  it('hang up emits', () => {
    const spy = vi.fn();
    fixture.componentInstance.hangUp.subscribe(spy);
    byLabel('Hang up')!.click();

    expect(spy).toHaveBeenCalled();
  });

  describe('chat', () => {
    it('appears once the data channel is open', () => {
      expect(byLabel('Open chat')).toBeNull();
      chat.channelOpen.set(true);
      fixture.detectChanges();
      expect(byLabel('Open chat')).toBeTruthy();
    });

    it('shows and says the unread count, and toggles the panel', () => {
      chat.channelOpen.set(true);
      chat.unread.set(2);
      fixture.detectChanges();

      const button = byLabel('Open chat (2 unread)')!;
      expect(button.querySelector('.mat-badge-content')?.textContent).toContain('2');

      button.click();
      chat.unread.set(0);
      fixture.detectChanges();
      expect(chat.togglePanel).toHaveBeenCalled();
      expect(byLabel('Close chat')!.getAttribute('aria-pressed')).toBe('true');
    });
  });

  describe('share screen', () => {
    function withShare(supported: boolean, isMobile = false): void {
      fixture.destroy();
      media.canScreenShare = supported;
      mobile.next(isMobile);
      fixture = TestBed.createComponent(CallControlsComponent);
      fixture.detectChanges();
    }

    it('is hidden where getDisplayMedia is missing, and on phones', () => {
      withShare(false);
      expect(byLabel('Share your screen')).toBeNull();
      withShare(true, true);
      expect(byLabel('Share your screen')).toBeNull();
    });

    it('toggles sharing on and off', () => {
      withShare(true);
      byLabel('Share your screen')!.click();
      fixture.detectChanges();
      expect(media.startScreenShare).toHaveBeenCalled();

      const stop = byLabel('Stop sharing your screen')!;
      expect(stop.getAttribute('aria-pressed')).toBe('true');
      expect(stop.textContent).toContain('cancel_presentation');
      stop.click();
      fixture.detectChanges();
      expect(media.stopScreenShare).toHaveBeenCalled();
      expect(byLabel('Share your screen')).toBeTruthy();
    });
  });

  describe('switch camera', () => {
    function show(isMobile: boolean, twoCameras: boolean): void {
      mobile.next(isMobile);
      media.hasMultipleCameras.set(twoCameras);
      fixture.detectChanges();
    }

    it('is only offered on a phone/tablet with two cameras', () => {
      show(true, false);
      expect(byLabel('Switch camera')).toBeNull();
      show(false, true);
      expect(byLabel('Switch camera')).toBeNull();
      show(true, true);
      expect(byLabel('Switch camera')).toBeTruthy();
    });

    it('flips, and is disabled while switching', () => {
      show(true, true);
      byLabel('Switch camera')!.click();
      expect(media.flip).toHaveBeenCalled();

      media.switching.set(true);
      fixture.detectChanges();
      expect(byLabel('Switch camera')!.disabled).toBe(true);

      media.switching.set(false);
      media.screenStream.set({} as MediaStream); // sharing: the camera isn't being sent
      fixture.detectChanges();
      expect(byLabel('Switch camera')!.disabled).toBe(true);
    });

    it('reports a failed switch', async () => {
      show(true, true);
      media.flip.mockResolvedValueOnce(false);
      const failed = vi.fn();
      fixture.componentInstance.flipFailed.subscribe(failed);

      byLabel('Switch camera')!.click();
      await vi.waitFor(() => expect(failed).toHaveBeenCalled());
    });
  });
});
