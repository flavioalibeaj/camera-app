import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  HostListener,
  inject,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { firstValueFrom } from 'rxjs';
import { MediaItem } from '../../../core/models/media-item.model';
import { MediaStorageService } from '../../../core/services/media-storage.service';
import { fileTimestamp } from '../../../core/utils/format.util';
import { extensionForMime } from '../../../core/utils/mime.util';
import { ConfirmDialogComponent, ConfirmDialogData } from '../../../shared/confirm-dialog/confirm-dialog.component';
import { BytesPipe } from '../../../shared/pipes/bytes.pipe';
import { DurationPipe } from '../../../shared/pipes/duration.pipe';

export interface MediaViewerData {
  items: MediaItem[];
  index: number;
}

export interface MediaViewerResult {
  deleted?: MediaItem;
}

export const VIEWER_DIALOG_CONFIG = {
  maxWidth: '100vw',
  maxHeight: '100vh',
  width: '100vw',
  height: '100%',
  panelClass: 'fullscreen-dialog',
} as const;

const SWIPE_THRESHOLD_PX = 50;

/** Builds `IMG_20261204_153012.jpg` / `VID_20261204_153012.webm`. */
export function mediaFileName(item: MediaItem): string {
  const prefix = item.type === 'photo' ? 'IMG' : 'VID';
  return `${prefix}_${fileTimestamp(item.createdAt)}.${extensionForMime(item.mimeType)}`;
}

@Component({
  selector: 'app-media-viewer-dialog',
  imports: [DatePipe, MatButtonModule, MatIconModule, MatTooltipModule, BytesPipe, DurationPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="viewer" (touchstart)="onTouchStart($event)" (touchend)="onTouchEnd($event)">
      <header class="bar">
        <button mat-icon-button (click)="close()" aria-label="Close" matTooltip="Close">
          <mat-icon>close</mat-icon>
        </button>
        <span class="counter" aria-live="polite">{{ index() + 1 }} / {{ items.length }}</span>
        <span class="spacer"></span>
        @if (url(); as href) {
          <a mat-icon-button [href]="href" [attr.download]="fileName()" aria-label="Download" matTooltip="Download">
            <mat-icon>download</mat-icon>
          </a>
        }
        @if (canShare()) {
          <button mat-icon-button (click)="share()" aria-label="Share" matTooltip="Share">
            <mat-icon>share</mat-icon>
          </button>
        }
        <button mat-icon-button (click)="remove()" aria-label="Delete" matTooltip="Delete">
          <mat-icon>delete</mat-icon>
        </button>
      </header>

      <div class="stage">
        @if (url(); as src) {
          @if (item().type === 'photo') {
            <img class="media" [src]="src" [alt]="'Photo taken ' + (item().createdAt | date: 'medium')" />
          } @else {
            <video class="media" [src]="src" controls playsinline [attr.aria-label]="'Video recorded ' + (item().createdAt | date: 'medium')"></video>
          }
        }

        @if (hasPrev()) {
          <button mat-icon-button class="nav prev" (click)="prev()" aria-label="Previous" matTooltip="Previous">
            <mat-icon>chevron_left</mat-icon>
          </button>
        }
        @if (hasNext()) {
          <button mat-icon-button class="nav next" (click)="next()" aria-label="Next" matTooltip="Next">
            <mat-icon>chevron_right</mat-icon>
          </button>
        }
      </div>

      <footer class="footer">
        <span>{{ item().createdAt | date: 'medium' }}</span>
        <span>{{ item().size | bytes }}</span>
        @if (item().width && item().height) {
          <span>{{ item().width }}×{{ item().height }}</span>
        }
        @if (item().type === 'video') {
          <span>{{ item().duration | duration }}</span>
        }
      </footer>
    </div>
  `,
  styles: `
    :host {
      display: block;
      height: 100%;
      background: #000;
      color: #fff;
    }
    .viewer {
      display: flex;
      flex-direction: column;
      height: 100%;
    }
    .bar,
    .footer {
      flex: none;
      display: flex;
      align-items: center;
      gap: 4px;
      padding: 4px 8px;
      background: rgb(0 0 0 / 60%);
    }
    .bar button,
    .bar a,
    .nav {
      color: #fff;
    }
    .counter {
      font: var(--mat-sys-label-large);
      margin-left: 8px;
    }
    .spacer {
      flex: 1;
    }
    .stage {
      position: relative;
      flex: 1;
      min-height: 0;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .media {
      max-width: 100%;
      max-height: 100%;
      object-fit: contain;
    }
    .nav {
      position: absolute;
      top: 50%;
      transform: translateY(-50%);
      background: rgb(0 0 0 / 40%);
    }
    .prev {
      left: 8px;
    }
    .next {
      right: 8px;
    }
    .footer {
      flex-wrap: wrap;
      justify-content: center;
      gap: 16px;
      padding: 12px 16px calc(12px + env(safe-area-inset-bottom));
      font: var(--mat-sys-body-medium);
    }
  `,
})
export class MediaViewerDialogComponent {
  private readonly data = inject<MediaViewerData>(MAT_DIALOG_DATA);
  private readonly dialogRef = inject<MatDialogRef<MediaViewerDialogComponent, MediaViewerResult>>(MatDialogRef);
  private readonly dialog = inject(MatDialog);
  private readonly storage = inject(MediaStorageService);

  protected readonly items = this.data.items;
  protected readonly index = signal(Math.min(Math.max(this.data.index, 0), this.items.length - 1));
  protected readonly item = computed(() => this.items[this.index()]);
  protected readonly hasPrev = computed(() => this.index() > 0);
  protected readonly hasNext = computed(() => this.index() < this.items.length - 1);
  protected readonly fileName = computed(() => mediaFileName(this.item()));
  protected readonly url = signal<string | null>(null);
  protected readonly canShare = computed(() => {
    const files = [this.file()];
    try {
      return typeof navigator !== 'undefined' && !!navigator.canShare?.({ files });
    } catch {
      return false;
    }
  });

  private readonly file = computed(
    () => new File([this.item().blob], this.fileName(), { type: this.item().mimeType.split(';')[0] }),
  );
  private touchStartX: number | null = null;

  constructor() {
    // One object URL at a time; revoke the previous one whenever the item changes.
    effect((onCleanup) => {
      const url = URL.createObjectURL(this.item().blob);
      this.url.set(url);
      onCleanup(() => URL.revokeObjectURL(url));
    });
    inject(DestroyRef).onDestroy(() => this.url.set(null));
  }

  prev(): void {
    if (this.hasPrev()) this.index.update((i) => i - 1);
  }

  next(): void {
    if (this.hasNext()) this.index.update((i) => i + 1);
  }

  close(result?: MediaViewerResult): void {
    this.dialogRef.close(result);
  }

  protected async share(): Promise<void> {
    try {
      await navigator.share({ files: [this.file()], title: this.fileName() });
    } catch (err) {
      if ((err as DOMException)?.name !== 'AbortError') console.error(err);
    }
  }

  protected async remove(): Promise<void> {
    const item = this.item();
    const ref = this.dialog.open<ConfirmDialogComponent, ConfirmDialogData, boolean>(ConfirmDialogComponent, {
      data: {
        title: item.type === 'photo' ? 'Delete photo?' : 'Delete video?',
        message: 'It will be removed from this device.',
        confirmText: 'Delete',
      },
    });
    if (!(await firstValueFrom(ref.afterClosed()))) return;
    await this.storage.delete(item.id);
    this.close({ deleted: item });
  }

  @HostListener('document:keydown', ['$event'])
  protected onKeydown(event: KeyboardEvent): void {
    // Don't steal arrow keys from a focused <video> (seeking) or from a confirm dialog on top.
    const target = event.target as HTMLElement | null;
    if (target?.tagName === 'VIDEO' || this.dialog.openDialogs.at(-1) !== this.dialogRef) return;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      this.prev();
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      this.next();
    }
  }

  protected onTouchStart(event: TouchEvent): void {
    this.touchStartX = event.changedTouches[0]?.clientX ?? null;
  }

  protected onTouchEnd(event: TouchEvent): void {
    if (this.touchStartX == null) return;
    const dx = (event.changedTouches[0]?.clientX ?? this.touchStartX) - this.touchStartX;
    this.touchStartX = null;
    if (dx > SWIPE_THRESHOLD_PX) this.prev();
    else if (dx < -SWIPE_THRESHOLD_PX) this.next();
  }
}
