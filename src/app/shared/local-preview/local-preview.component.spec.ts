import { computed, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MediaService } from '../../core/services/media.service';
import { LocalPreviewComponent } from './local-preview.component';

class FakeMedia {
  localStream = signal<MediaStream | null>(null);
  micEnabled = signal(true);
  camEnabled = signal(true);
  starting = signal(false);
  facingMode = signal<'user' | 'environment'>('user');
  screenStream = signal<MediaStream | null>(null);
  sharing = computed(() => this.screenStream() !== null);
  hasAudio = signal(true);
  toggleMic = vi.fn();
  toggleCamera = vi.fn();
}

describe('LocalPreviewComponent', () => {
  let fixture: ComponentFixture<LocalPreviewComponent>;
  let media: FakeMedia;

  beforeEach(async () => {
    media = new FakeMedia();
    await TestBed.configureTestingModule({
      imports: [LocalPreviewComponent],
      providers: [{ provide: MediaService, useValue: media }],
    }).compileComponents();
    fixture = TestBed.createComponent(LocalPreviewComponent);
    fixture.detectChanges();
  });

  const video = () => (fixture.nativeElement as HTMLElement).querySelector('video')!;

  it('mirrors the selfie camera only', () => {
    expect(video().classList).toContain('mirrored');

    media.facingMode.set('environment');
    fixture.detectChanges();
    expect(video().classList).not.toContain('mirrored');
  });

  it('shows your shared screen, unmirrored, even with the camera off', () => {
    const camera = {} as MediaStream;
    const screen = {} as MediaStream;
    media.localStream.set(camera);
    media.camEnabled.set(false);
    fixture.detectChanges();
    expect(video().srcObject).toBe(camera);

    media.screenStream.set(screen);
    fixture.detectChanges();
    expect(video().srcObject).toBe(screen);
    expect(video().classList).not.toContain('mirrored');
    expect(video().classList).not.toContain('hidden');

    media.screenStream.set(null);
    fixture.detectChanges();
    expect(video().srcObject).toBe(camera);
  });

  it('shows a placeholder when the camera is off', () => {
    media.camEnabled.set(false);
    fixture.detectChanges();

    expect(video().classList).toContain('hidden');
    expect((fixture.nativeElement as HTMLElement).querySelector('[aria-label="Camera is off"]')).toBeTruthy();
  });
});
