import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CallService, CallState } from '../../../core/services/call.service';
import { PeerConnectionService } from '../../../core/services/peer-connection.service';
import { CallStats } from '../../../core/utils/rtc-stats.util';
import { ConnectionStatusComponent } from './connection-status.component';

const lanStats: CallStats = {
  roundTripTimeMs: 12,
  bitrateInKbps: 1850,
  bitrateOutKbps: 1620,
  packetsLost: 3,
  frameWidth: 1280,
  frameHeight: 720,
  fps: 30,
  candidateType: 'host',
  remoteCandidateType: 'host',
  timestamp: 0,
  bytesIn: 0,
  bytesOut: 0,
};

class FakePeer {
  stats = signal<CallStats | null>(null);
  hasTurn = false;
  forceRelay = signal(false);
  setForceRelay = vi.fn((on: boolean) => this.forceRelay.set(on));
}

describe('ConnectionStatusComponent', () => {
  let fixture: ComponentFixture<ConnectionStatusComponent>;
  let state: ReturnType<typeof signal<CallState>>;
  let peer: FakePeer;

  async function setup(hasTurn = false): Promise<void> {
    state = signal<CallState>('in-call');
    peer = new FakePeer();
    peer.hasTurn = hasTurn;
    await TestBed.configureTestingModule({
      imports: [ConnectionStatusComponent],
      providers: [
        { provide: CallService, useValue: { state } },
        { provide: PeerConnectionService, useValue: peer },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(ConnectionStatusComponent);
    fixture.detectChanges();
  }

  const el = () => fixture.nativeElement as HTMLElement;
  const chip = () => el().querySelector('button.chip') as HTMLButtonElement | null;
  const panel = () => el().querySelector('#connection-details');

  function openPanel(): void {
    chip()!.click();
    fixture.detectChanges();
  }

  it.each([
    ['connecting', 'Connecting…', 'pending'],
    ['in-call', 'Connected', 'good'],
    ['reconnecting', 'Reconnecting…', 'bad'],
  ] as const)('%s → "%s"', async (callState, label, tone) => {
    await setup();
    state.set(callState);
    fixture.detectChanges();

    expect(chip()!.textContent).toContain(label);
    expect(chip()!.classList).toContain(tone);
  });

  it('says "Poor connection" when the round trip is over 400 ms', async () => {
    await setup();
    peer.stats.set({ ...lanStats, roundTripTimeMs: 401 });
    fixture.detectChanges();

    expect(chip()!.textContent).toContain('Poor connection');
    expect(chip()!.classList).toContain('warn');
  });

  it('shows nothing outside a call', async () => {
    await setup();
    state.set('waiting');
    fixture.detectChanges();
    expect(chip()).toBeNull();
  });

  it('opens and closes the details (button, Esc), with aria-expanded', async () => {
    await setup();
    expect(chip()!.getAttribute('aria-expanded')).toBe('false');

    openPanel();
    expect(panel()).toBeTruthy();
    expect(chip()!.getAttribute('aria-expanded')).toBe('true');

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(panel()).toBeNull();

    openPanel();
    (el().querySelector('[aria-label="Close connection details"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(panel()).toBeNull();
  });

  it('explains the numbers in plain words', async () => {
    await setup();
    peer.stats.set(lanStats);
    openPanel();
    const text = panel()!.textContent!;

    expect(text).toContain('host ↔ host');
    expect(text).toContain('Direct, on the same network');
    expect(text).toContain('12 ms');
    expect(text).toContain('↓ 1850 · ↑ 1620 kbps');
    expect(text).toContain('1280×720 @ 30 fps');
  });

  it.each([
    [{ candidateType: 'srflx', remoteCandidateType: 'host' }, 'found with STUN'],
    [{ candidateType: 'relay', remoteCandidateType: 'srflx' }, 'Relayed through a TURN server'],
  ] as const)('names the path %o', async (types, help) => {
    await setup();
    peer.stats.set({ ...lanStats, ...types });
    openPanel();
    expect(panel()!.textContent).toContain(help);
  });

  it('without TURN there is no relay switch, just a hint', async () => {
    await setup(false);
    openPanel();

    expect(el().querySelector('mat-slide-toggle')).toBeNull();
    expect(panel()!.textContent).toContain('No TURN server configured');
  });

  it('with TURN the switch forces relay', async () => {
    await setup(true);
    openPanel();

    (el().querySelector('mat-slide-toggle button') as HTMLButtonElement).click();
    expect(peer.setForceRelay).toHaveBeenCalledWith(true);
  });
});
