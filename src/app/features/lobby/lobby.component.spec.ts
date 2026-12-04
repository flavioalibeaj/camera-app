import { computed, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HarnessLoader } from '@angular/cdk/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { MatButtonHarness } from '@angular/material/button/testing';
import { MatInputHarness } from '@angular/material/input/testing';
import { provideRouter, Router } from '@angular/router';
import { CameraError } from '../../core/services/camera.service';
import { MediaService } from '../../core/services/media.service';
import { NAME_STORAGE_KEY } from '../../core/utils/display-name.util';
import { LobbyComponent } from './lobby.component';

class FakeMediaService {
  localStream = signal<MediaStream | null>(null);
  micEnabled = signal(true);
  camEnabled = signal(true);
  error = signal<CameraError | null>(null);
  starting = signal(false);
  facingMode = signal<'user' | 'environment'>('user');
  screenStream = signal<MediaStream | null>(null);
  sharing = computed(() => this.screenStream() !== null);
  hasAudio = computed(() => true);
  hasVideo = computed(() => true);
  start = vi.fn(async () => true);
  stopAll = vi.fn();
  toggleMic = vi.fn(() => this.micEnabled.update((v) => !v));
  toggleCamera = vi.fn(() => this.camEnabled.update((v) => !v));
}

describe('LobbyComponent', () => {
  let fixture: ComponentFixture<LobbyComponent>;
  let loader: HarnessLoader;
  let media: FakeMediaService;
  let navigate: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    localStorage.clear();
    media = new FakeMediaService();
    await TestBed.configureTestingModule({
      imports: [LobbyComponent],
      providers: [provideRouter([]), { provide: MediaService, useValue: media }],
    }).compileComponents();
    navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  });

  afterEach(() => localStorage.clear());

  function create(): void {
    fixture = TestBed.createComponent(LobbyComponent);
    loader = TestbedHarnessEnvironment.loader(fixture);
    fixture.detectChanges();
  }

  const nameInput = () => loader.getHarness(MatInputHarness.with({ selector: '[autocomplete="nickname"]' }));
  const codeInput = () => loader.getHarness(MatInputHarness.with({ selector: '[placeholder="abc-defg-hij"]' }));
  const newCallButton = () => loader.getHarness(MatButtonHarness.with({ text: /New call/ }));
  const joinButton = () => loader.getHarness(MatButtonHarness.with({ text: 'Join' }));

  it('starts the camera preview on init', () => {
    create();
    expect(media.start).toHaveBeenCalled();
  });

  it('disables both buttons until a name is entered', async () => {
    create();
    await (await codeInput()).setValue('abc-defg-hij');

    expect(await (await newCallButton()).isDisabled()).toBe(true);
    expect(await (await joinButton()).isDisabled()).toBe(true);

    await (await nameInput()).setValue('   '); // spaces only is not a name
    expect(await (await newCallButton()).isDisabled()).toBe(true);

    await (await nameInput()).setValue('Alice');
    expect(await (await newCallButton()).isDisabled()).toBe(false);
    expect(await (await joinButton()).isDisabled()).toBe(false);
  });

  it('New call navigates to a fresh room and remembers the name', async () => {
    create();
    await (await nameInput()).setValue('  Alice ');
    await (await newCallButton()).click();

    expect(navigate).toHaveBeenCalledTimes(1);
    const [commands] = navigate.mock.calls[0] as [string[]];
    expect(commands[0]).toBe('/room');
    expect(commands[1]).toMatch(/^[a-z]{3}-[a-z]{4}-[a-z]{3}$/);
    expect(localStorage.getItem(NAME_STORAGE_KEY)).toBe('Alice');
  });

  it('pre-fills the remembered name', async () => {
    localStorage.setItem(NAME_STORAGE_KEY, 'Bob');
    create();

    expect(await (await nameInput()).getValue()).toBe('Bob');
    expect(await (await newCallButton()).isDisabled()).toBe(false);
  });

  it('joins a room from a pasted link', async () => {
    localStorage.setItem(NAME_STORAGE_KEY, 'Bob');
    create();
    await (await codeInput()).setValue('http://localhost:4200/room/ABC-defg-hij');
    await (await joinButton()).click();

    expect(navigate).toHaveBeenCalledWith(['/room', 'abc-defg-hij']);
  });

  it('pre-fills the code from ?code= so rejoining is one click', async () => {
    localStorage.setItem(NAME_STORAGE_KEY, 'Bob');
    fixture = TestBed.createComponent(LobbyComponent);
    fixture.componentRef.setInput('code', 'abc-defg-hij');
    loader = TestbedHarnessEnvironment.loader(fixture);
    fixture.detectChanges();

    expect(await (await codeInput()).getValue()).toBe('abc-defg-hij');
    expect(await (await joinButton()).isDisabled()).toBe(false);
    await (await joinButton()).click();
    expect(navigate).toHaveBeenCalledWith(['/room', 'abc-defg-hij']);
  });

  it('shows an error and stays put for an invalid code', async () => {
    localStorage.setItem(NAME_STORAGE_KEY, 'Bob');
    create();
    await (await codeInput()).setValue('not a code!');
    await (await joinButton()).click();

    expect(navigate).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain("That doesn't look like a room code");
  });

  it('keeps the stream when handing off to a room, releases it otherwise', async () => {
    localStorage.setItem(NAME_STORAGE_KEY, 'Bob');
    create();
    await (await newCallButton()).click();
    fixture.destroy();
    expect(media.stopAll).not.toHaveBeenCalled();

    create();
    fixture.destroy(); // e.g. clicked "Gallery" instead
    expect(media.stopAll).toHaveBeenCalledTimes(1);
  });

  it('mic and camera toggles call MediaService', async () => {
    create();
    await (await loader.getHarness(MatButtonHarness.with({ selector: '[aria-label="Mute microphone"]' }))).click();
    await (await loader.getHarness(MatButtonHarness.with({ selector: '[aria-label="Turn camera off"]' }))).click();

    expect(media.toggleMic).toHaveBeenCalled();
    expect(media.toggleCamera).toHaveBeenCalled();
    // The labels flip so screen readers announce the new action.
    expect(await loader.getHarness(MatButtonHarness.with({ selector: '[aria-label="Unmute microphone"]' }))).toBeTruthy();
    expect(fixture.nativeElement.querySelector('[aria-label="Camera is off"]')).toBeTruthy();
  });

  it('shows the permission card instead of the preview on error', () => {
    media.error.set('permission-denied');
    create();

    expect(fixture.nativeElement.querySelector('app-permission-card')?.textContent).toContain('Camera access is blocked');
    expect(fixture.nativeElement.querySelector('app-local-preview')).toBeNull();
  });
});
