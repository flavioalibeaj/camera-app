import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { HarnessLoader } from '@angular/cdk/testing';
import { MatButtonToggleHarness } from '@angular/material/button-toggle/testing';
import { MatButtonHarness } from '@angular/material/button/testing';
import { provideRouter } from '@angular/router';
import { MediaItem } from '../../core/models/media-item.model';
import {
  CameraError,
  CameraPermission,
  CameraService,
  FacingMode,
  Resolution,
} from '../../core/services/camera.service';
import { MediaStorageService } from '../../core/services/media-storage.service';
import { CameraComponent } from './camera.component';

class FakeCameraService {
  stream = signal<MediaStream | null>(null);
  facingMode = signal<FacingMode>('environment');
  resolution = signal<Resolution>('1080p');
  isRecording = signal(false);
  recordingSeconds = signal(0);
  error = signal<CameraError | null>(null);
  permission = signal<CameraPermission>('prompt');
  starting = signal(false);
  start = vi.fn(async () => true);
  stop = vi.fn();
  flip = vi.fn(async () => true);
  setResolution = vi.fn(async () => undefined);
  capturePhoto = vi.fn();
  startRecording = vi.fn(() => this.isRecording.set(true));
  stopRecording = vi.fn(async () => {
    this.isRecording.set(false);
    return { blob: new Blob([]), duration: 0, mimeType: 'video/webm' };
  });
}

class FakeStorageService {
  items = signal<MediaItem[]>([]);
  save = vi.fn();
}

function fakeStream(): MediaStream {
  return {
    getTracks: () => [],
    getVideoTracks: () => [{ getSettings: () => ({}) }],
    getAudioTracks: () => [],
  } as unknown as MediaStream;
}

describe('CameraComponent', () => {
  let fixture: ComponentFixture<CameraComponent>;
  let camera: FakeCameraService;
  let loader: HarnessLoader;

  beforeEach(async () => {
    camera = new FakeCameraService();
    await TestBed.configureTestingModule({
      imports: [CameraComponent],
      providers: [
        provideRouter([]),
        { provide: CameraService, useValue: camera },
        { provide: MediaStorageService, useClass: FakeStorageService },
      ],
    }).compileComponents();
  });

  function create(): void {
    fixture = TestBed.createComponent(CameraComponent);
    loader = TestbedHarnessEnvironment.loader(fixture);
    fixture.detectChanges();
  }

  it('starts the camera on init and stops it on destroy', () => {
    create();
    expect(camera.start).toHaveBeenCalled();
    fixture.destroy();
    expect(camera.stop).toHaveBeenCalled();
  });

  it('switches the shutter icon when Video mode is selected', async () => {
    camera.stream.set(fakeStream());
    camera.permission.set('granted');
    create();

    const shutter = () => fixture.nativeElement.querySelector('.shutter mat-icon') as HTMLElement;
    expect(shutter().textContent?.trim()).toBe('photo_camera');

    const videoToggle = await loader.getHarness(MatButtonToggleHarness.with({ text: 'Video' }));
    await videoToggle.check();

    expect(await videoToggle.isChecked()).toBe(true);
    expect(shutter().textContent?.trim()).toBe('fiber_manual_record');
  });

  it('shows the stop icon while recording', async () => {
    camera.stream.set(fakeStream());
    camera.permission.set('granted');
    create();

    await (await loader.getHarness(MatButtonToggleHarness.with({ text: 'Video' }))).check();
    await (await loader.getHarness(MatButtonHarness.with({ selector: '.shutter' }))).click();

    expect(camera.startRecording).toHaveBeenCalled();
    const icon = fixture.nativeElement.querySelector('.shutter mat-icon') as HTMLElement;
    expect(icon.textContent?.trim()).toBe('stop');
    expect(fixture.nativeElement.querySelector('.shutter').classList).toContain('recording');
  });

  it('renders the permission card when permission is denied', async () => {
    camera.permission.set('denied');
    camera.error.set('permission-denied');
    create();
    await fixture.whenStable();

    const card = fixture.nativeElement.querySelector('app-permission-card') as HTMLElement;
    expect(card).toBeTruthy();
    expect(card.textContent).toContain('Camera access is blocked');
    expect(card.textContent).toContain('Site settings');
    expect(fixture.nativeElement.querySelector('video')).toBeNull();
  });

  it('explains HTTPS for an insecure context', async () => {
    camera.error.set('insecure-context');
    create();
    await fixture.whenStable();

    const card = fixture.nativeElement.querySelector('app-permission-card') as HTMLElement;
    expect(card.textContent).toContain('HTTPS');
  });
});
