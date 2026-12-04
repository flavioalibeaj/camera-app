import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MediaService } from '../../core/services/media.service';
import { LocalPreviewComponent } from './local-preview.component';

class FakeMedia {
  localStream = signal<MediaStream | null>(null);
  micEnabled = signal(true);
  camEnabled = signal(true);
  starting = signal(false);
  facingMode = signal<'user' | 'environment'>('user');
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

  it('shows a placeholder when the camera is off', () => {
    media.camEnabled.set(false);
    fixture.detectChanges();

    expect(video().classList).toContain('hidden');
    expect((fixture.nativeElement as HTMLElement).querySelector('[aria-label="Camera is off"]')).toBeTruthy();
  });
});
