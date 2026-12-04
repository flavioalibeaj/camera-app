import { computed, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MediaService } from '../../../core/services/media.service';
import { CallControlsComponent } from './call-controls.component';

class FakeMedia {
  micEnabled = signal(true);
  camEnabled = signal(true);
  hasAudio = computed(() => true);
  toggleMic = vi.fn(() => this.micEnabled.update((v) => !v));
  toggleCamera = vi.fn(() => this.camEnabled.update((v) => !v));
}

describe('CallControlsComponent', () => {
  let fixture: ComponentFixture<CallControlsComponent>;
  let media: FakeMedia;

  beforeEach(async () => {
    media = new FakeMedia();
    await TestBed.configureTestingModule({
      imports: [CallControlsComponent],
      providers: [{ provide: MediaService, useValue: media }],
    }).compileComponents();
    fixture = TestBed.createComponent(CallControlsComponent);
    fixture.detectChanges();
  });

  const byLabel = (label: string) =>
    (fixture.nativeElement as HTMLElement).querySelector(`[aria-label="${label}"]`) as HTMLButtonElement | null;

  it('every button has an aria-label', () => {
    const buttons = [...(fixture.nativeElement as HTMLElement).querySelectorAll('button')];
    expect(buttons).toHaveLength(3);
    expect(buttons.every((b) => !!b.getAttribute('aria-label'))).toBe(true);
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
});
