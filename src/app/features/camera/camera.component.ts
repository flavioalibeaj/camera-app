import { LiveAnnouncer } from '@angular/cdk/a11y';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  HostListener,
  inject,
  OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatChipsModule } from '@angular/material/chips';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatRadioModule } from '@angular/material/radio';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Router, RouterLink } from '@angular/router';
import { MediaType } from '../../core/models/media-item.model';
import { CameraService, RecordingResult, Resolution } from '../../core/services/camera.service';
import { MediaStorageService } from '../../core/services/media-storage.service';
import { DurationPipe } from '../../shared/pipes/duration.pipe';
import { PermissionCardComponent } from '../../shared/permission-card/permission-card.component';

export type CaptureMode = 'photo' | 'video';

@Component({
  selector: 'app-camera',
  imports: [
    RouterLink,
    MatButtonModule,
    MatButtonToggleModule,
    MatChipsModule,
    MatIconModule,
    MatMenuModule,
    MatProgressSpinnerModule,
    MatRadioModule,
    MatTooltipModule,
    DurationPipe,
    PermissionCardComponent,
  ],
  templateUrl: './camera.component.html',
  styleUrl: './camera.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CameraComponent implements OnInit {
  protected readonly camera = inject(CameraService);
  protected readonly storage = inject(MediaStorageService);
  private readonly snackBar = inject(MatSnackBar);
  private readonly router = inject(Router);
  private readonly announcer = inject(LiveAnnouncer);

  private readonly video = viewChild<ElementRef<HTMLVideoElement>>('preview');

  protected readonly mode = signal<CaptureMode>('photo');
  protected readonly flash = signal(false);
  protected readonly saving = signal(false);
  protected readonly resolutions: Resolution[] = ['720p', '1080p'];

  protected readonly showCard = computed(
    () =>
      !!this.camera.error() ||
      this.camera.permission() === 'denied' ||
      this.camera.permission() === 'unsupported' ||
      (!this.camera.stream() && !this.camera.starting()),
  );

  /** Mirror only a user-facing (selfie) camera. Prefer what the track reports. */
  protected readonly mirrored = computed(() => {
    const track = this.camera.stream()?.getVideoTracks()[0];
    const actual = track?.getSettings?.().facingMode;
    return (actual || this.camera.facingMode()) === 'user';
  });

  protected readonly shutterIcon = computed(() => {
    if (this.mode() === 'photo') return 'photo_camera';
    return this.camera.isRecording() ? 'stop' : 'fiber_manual_record';
  });

  protected readonly shutterLabel = computed(() => {
    if (this.mode() === 'photo') return 'Take photo';
    return this.camera.isRecording() ? 'Stop recording' : 'Start recording';
  });

  protected readonly lastItem = computed(() => this.storage.items()[0] ?? null);

  private pausedByVisibility = false;

  constructor() {
    effect(() => {
      const el = this.video()?.nativeElement;
      const stream = this.camera.stream();
      if (el && el.srcObject !== stream) {
        el.srcObject = stream;
      }
    });

    inject(DestroyRef).onDestroy(() => {
      if (this.camera.isRecording()) {
        // Leaving the route while recording: keep the clip.
        void this.camera
          .stopRecording()
          .then((r) => {
            this.camera.stop();
            return this.saveVideo(r, false);
          })
          .catch((err) => {
            console.error(err);
            this.camera.stop();
          });
      } else {
        this.camera.stop();
      }
    });
  }

  ngOnInit(): void {
    void this.camera.start();
  }

  protected retry(): void {
    void this.camera.start();
  }

  protected setMode(mode: CaptureMode): void {
    if (!this.camera.isRecording()) this.mode.set(mode);
  }

  async shutter(): Promise<void> {
    if (this.saving() || !this.camera.stream()) return;
    if (this.mode() === 'photo') {
      await this.takePhoto();
    } else if (this.camera.isRecording()) {
      await this.stopRecording();
    } else {
      this.startRecording();
    }
  }

  async flip(): Promise<void> {
    if (this.camera.isRecording() || this.camera.starting()) return;
    const switched = await this.camera.flip();
    if (!switched) {
      this.snackBar.open('No other camera available', 'OK', { duration: 3000, verticalPosition: 'top' });
    }
  }

  protected setResolution(resolution: Resolution): void {
    void this.camera.setResolution(resolution);
  }

  @HostListener('document:keydown', ['$event'])
  protected onKeydown(event: KeyboardEvent): void {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target as HTMLElement | null;
    // Let focused controls handle their own keys, and ignore keys inside menus/dialogs.
    if (target?.closest('button, a, input, textarea, select, [contenteditable], .cdk-overlay-container')) return;

    if (event.code === 'Space' || event.key === ' ') {
      event.preventDefault();
      void this.shutter();
    } else if (event.key === 'f' || event.key === 'F') {
      event.preventDefault();
      void this.flip();
    }
  }

  @HostListener('document:visibilitychange')
  protected async onVisibilityChange(): Promise<void> {
    if (document.hidden) {
      if (!this.camera.stream() && !this.camera.starting()) return;
      this.pausedByVisibility = true;
      if (this.camera.isRecording()) {
        try {
          const result = await this.camera.stopRecording();
          this.camera.stop();
          await this.saveVideo(result, true);
        } catch {
          this.camera.stop();
        }
      } else {
        this.camera.stop();
      }
    } else if (this.pausedByVisibility) {
      this.pausedByVisibility = false;
      await this.camera.start();
    }
  }

  private async takePhoto(): Promise<void> {
    const el = this.video()?.nativeElement;
    if (!el) return;
    try {
      const blob = await this.camera.capturePhoto(el);
      this.triggerFlash();
      await this.persist(blob, 'photo', {
        width: el.videoWidth,
        height: el.videoHeight,
        mimeType: 'image/jpeg',
      });
    } catch (err) {
      this.showError(err);
    }
  }

  private startRecording(): void {
    try {
      this.camera.startRecording();
      void this.announcer.announce('Recording started', 'assertive');
    } catch (err) {
      this.showError(err);
    }
  }

  private async stopRecording(): Promise<void> {
    try {
      const result = await this.camera.stopRecording();
      await this.saveVideo(result, true);
    } catch (err) {
      this.showError(err);
    }
  }

  private async saveVideo(result: RecordingResult, notify: boolean): Promise<void> {
    // `notify` is false when the component is already being destroyed.
    if (notify) void this.announcer.announce('Recording stopped', 'assertive');
    if (result.blob.size === 0) {
      if (notify) this.snackBar.open('Recording was empty', 'OK', { duration: 3000, verticalPosition: 'top' });
      return;
    }
    await this.persist(result.blob, 'video', { duration: result.duration, mimeType: result.mimeType }, notify);
  }

  private async persist(
    blob: Blob,
    type: MediaType,
    meta: Parameters<MediaStorageService['save']>[2],
    notify = true,
  ): Promise<void> {
    this.saving.set(true);
    try {
      await this.storage.save(blob, type, meta);
      if (notify) {
        this.snackBar
          .open(type === 'photo' ? 'Photo saved' : 'Video saved', 'View', { duration: 4000, verticalPosition: 'top' })
          .onAction()
          .subscribe(() => void this.router.navigate(['/gallery']));
      }
    } catch (err) {
      console.error(err);
      this.snackBar.open('Could not save. Storage may be full.', 'OK', { duration: 5000, verticalPosition: 'top' });
    } finally {
      this.saving.set(false);
    }
  }

  private triggerFlash(): void {
    this.flash.set(true);
    setTimeout(() => this.flash.set(false), 250);
  }

  private showError(err: unknown): void {
    console.error(err);
    const message = err instanceof Error && err.message ? err.message : 'Something went wrong';
    this.snackBar.open(message, 'OK', { duration: 4000, verticalPosition: 'top' });
  }
}
