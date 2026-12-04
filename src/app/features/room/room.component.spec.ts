import { computed, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { CallService, CallState } from '../../core/services/call.service';
import { MediaService } from '../../core/services/media.service';
import { PeerConnectionService } from '../../core/services/peer-connection.service';
import { NAME_STORAGE_KEY } from '../../core/utils/display-name.util';
import { RoomComponent } from './room.component';

class FakeCall {
  state = signal<CallState>('idle');
  peerName = signal<string | null>(null);
  start = vi.fn(async () => undefined);
  hangUp = vi.fn(() => this.state.set('ended'));
}

class FakePeer {
  remoteStream = signal<MediaStream | null>(null);
  connectionState = signal<RTCPeerConnectionState>('new');
  iceConnectionState = signal<RTCIceConnectionState>('new');
  signalingState = signal<RTCSignalingState>('stable');
}

class FakeMedia {
  localStream = signal<MediaStream | null>(null);
  micEnabled = signal(true);
  camEnabled = signal(true);
  starting = signal(false);
  hasAudio = computed(() => true);
  toggleMic = vi.fn();
  toggleCamera = vi.fn();
}

describe('RoomComponent', () => {
  let fixture: ComponentFixture<RoomComponent>;
  let call: FakeCall;
  let navigate: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    localStorage.clear();
    call = new FakeCall();
    await TestBed.configureTestingModule({
      imports: [RoomComponent],
      providers: [
        provideRouter([]),
        { provide: CallService, useValue: call },
        { provide: PeerConnectionService, useClass: FakePeer },
        { provide: MediaService, useClass: FakeMedia },
      ],
    }).compileComponents();
    navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  });

  afterEach(() => localStorage.clear());

  function create(): void {
    fixture = TestBed.createComponent(RoomComponent);
    fixture.componentRef.setInput('id', 'abc-defg-hij');
    fixture.detectChanges();
  }

  const text = () => (fixture.nativeElement as HTMLElement).textContent ?? '';

  it('starts the call with the room id and the remembered name', () => {
    localStorage.setItem(NAME_STORAGE_KEY, 'Alice');
    create();
    expect(call.start).toHaveBeenCalledWith('abc-defg-hij', 'Alice');
  });

  it('falls back to "Guest" without a remembered name', () => {
    create();
    expect(call.start).toHaveBeenCalledWith('abc-defg-hij', 'Guest');
  });

  it('shows the call state and the other person’s name', () => {
    create();
    call.state.set('waiting');
    fixture.detectChanges();
    expect(text()).toContain('Waiting for someone to join');

    call.state.set('in-call');
    call.peerName.set('Bob');
    fixture.detectChanges();
    expect(text()).toContain('Connected');
    expect(text()).toContain('with Bob');
  });

  it('Hang up hangs up and returns to the lobby', () => {
    create();
    (fixture.nativeElement.querySelector('[aria-label="Hang up"]') as HTMLButtonElement).click();

    expect(call.hangUp).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith(['/call']);
  });

  it('leaving the page hangs up (but not twice)', () => {
    create();
    fixture.destroy();
    expect(call.hangUp).toHaveBeenCalledTimes(1);

    create();
    (fixture.nativeElement.querySelector('[aria-label="Hang up"]') as HTMLButtonElement).click();
    fixture.destroy();
    expect(call.hangUp).toHaveBeenCalledTimes(2); // once per room visit
  });
});
