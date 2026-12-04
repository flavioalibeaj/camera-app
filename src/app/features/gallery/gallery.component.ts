import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatChipsModule } from '@angular/material/chips';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatToolbarModule } from '@angular/material/toolbar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { MediaItem, MediaType } from '../../core/models/media-item.model';
import { MediaStorageService } from '../../core/services/media-storage.service';
import { formatRelative } from '../../core/utils/format.util';
import { ConfirmDialogComponent, ConfirmDialogData } from '../../shared/confirm-dialog/confirm-dialog.component';
import { DurationPipe } from '../../shared/pipes/duration.pipe';
import {
  MediaViewerData,
  MediaViewerDialogComponent,
  MediaViewerResult,
  VIEWER_DIALOG_CONFIG,
} from './media-viewer-dialog/media-viewer-dialog.component';

export type GalleryFilter = 'all' | MediaType;

const UNDO_MS = 5000;

@Component({
  selector: 'app-gallery',
  imports: [
    RouterLink,
    MatButtonModule,
    MatCardModule,
    MatCheckboxModule,
    MatChipsModule,
    MatIconModule,
    MatToolbarModule,
    MatTooltipModule,
    DurationPipe,
  ],
  templateUrl: './gallery.component.html',
  styleUrl: './gallery.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GalleryComponent implements OnInit {
  protected readonly storage = inject(MediaStorageService);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);

  protected readonly filter = signal<GalleryFilter>('all');
  protected readonly selecting = signal(false);
  protected readonly selected = signal<ReadonlySet<string>>(new Set());

  protected readonly counts = computed(() => {
    const items = this.storage.items();
    const photo = items.filter((i) => i.type === 'photo').length;
    return { all: items.length, photo, video: items.length - photo };
  });

  protected readonly filters = computed(() => {
    const c = this.counts();
    return [
      { value: 'all' as const, label: 'All', count: c.all },
      { value: 'photo' as const, label: 'Photos', count: c.photo },
      { value: 'video' as const, label: 'Videos', count: c.video },
    ];
  });

  protected readonly visible = computed(() => {
    const f = this.filter();
    const items = this.storage.items();
    return f === 'all' ? items : items.filter((i) => i.type === f);
  });

  ngOnInit(): void {
    void this.storage.refresh();
  }

  protected setFilter(value: GalleryFilter): void {
    this.filter.set(value);
    this.selected.set(new Set());
  }

  protected toggleSelecting(): void {
    this.selecting.update((v) => !v);
    this.selected.set(new Set());
  }

  protected toggleSelected(id: string): void {
    this.selected.update((set) => {
      const next = new Set(set);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  protected onTile(item: MediaItem, index: number): void {
    if (this.selecting()) {
      this.toggleSelected(item.id);
    } else {
      this.openViewer(index);
    }
  }

  protected openViewer(index: number): void {
    const ref = this.dialog.open<MediaViewerDialogComponent, MediaViewerData, MediaViewerResult>(
      MediaViewerDialogComponent,
      { ...VIEWER_DIALOG_CONFIG, data: { items: this.visible(), index } },
    );
    ref.afterClosed().subscribe((result) => {
      if (result?.deleted) this.offerUndo([result.deleted]);
    });
  }

  protected async deleteSelected(): Promise<void> {
    const ids = this.selected();
    if (ids.size === 0) return;
    const items = this.storage.items().filter((i) => ids.has(i.id));
    const ref = this.dialog.open<ConfirmDialogComponent, ConfirmDialogData, boolean>(ConfirmDialogComponent, {
      data: {
        title: `Delete ${items.length} ${items.length === 1 ? 'item' : 'items'}?`,
        message: 'They will be removed from this device.',
        confirmText: 'Delete',
      },
    });
    if (!(await firstValueFrom(ref.afterClosed()))) return;
    await this.storage.deleteMany(items.map((i) => i.id));
    this.selected.set(new Set());
    this.selecting.set(false);
    this.offerUndo(items);
  }

  protected relativeDate(time: number): string {
    return formatRelative(time);
  }

  protected tileLabel(item: MediaItem): string {
    const kind = item.type === 'photo' ? 'Photo' : 'Video';
    return `${kind}, ${new Date(item.createdAt).toLocaleString()}`;
  }

  /** Deleted items are kept in memory for 5 s so they can be put back. */
  private offerUndo(items: MediaItem[]): void {
    this.snackBar
      .open('Deleted', 'Undo', { duration: UNDO_MS })
      .onAction()
      .subscribe(() => void this.storage.restore(items));
  }
}
