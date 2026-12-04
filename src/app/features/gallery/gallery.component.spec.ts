import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { HarnessLoader } from '@angular/cdk/testing';
import { MatButtonHarness } from '@angular/material/button/testing';
import { MatChipOptionHarness } from '@angular/material/chips/testing';
import { MatDialogHarness } from '@angular/material/dialog/testing';
import { provideRouter } from '@angular/router';
import { MediaItem, MediaType } from '../../core/models/media-item.model';
import { MediaStorageService } from '../../core/services/media-storage.service';
import { GalleryComponent } from './gallery.component';

function item(id: string, type: MediaType, createdAt: number): MediaItem {
  return {
    id,
    type,
    mimeType: type === 'photo' ? 'image/jpeg' : 'video/webm',
    blob: new Blob(['x'], { type: type === 'photo' ? 'image/jpeg' : 'video/webm' }),
    thumbnail: 'data:image/jpeg;base64,AAAA',
    size: 1,
    duration: type === 'video' ? 12 : undefined,
    createdAt,
  };
}

class FakeStorageService {
  items = signal<MediaItem[]>([]);
  refresh = vi.fn(async () => undefined);
  delete = vi.fn(async () => undefined);
  deleteMany = vi.fn(async () => undefined);
  restore = vi.fn(async () => undefined);
}

describe('GalleryComponent', () => {
  let fixture: ComponentFixture<GalleryComponent>;
  let storage: FakeStorageService;
  let loader: HarnessLoader;

  beforeEach(async () => {
    storage = new FakeStorageService();
    // jsdom has no object URL support; the viewer needs it.
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:test'), revokeObjectURL: vi.fn() }));

    await TestBed.configureTestingModule({
      imports: [GalleryComponent],
      providers: [provideRouter([]), { provide: MediaStorageService, useValue: storage }],
    }).compileComponents();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function create(): Promise<void> {
    fixture = TestBed.createComponent(GalleryComponent);
    loader = TestbedHarnessEnvironment.documentRootLoader(fixture);
    fixture.detectChanges();
    await fixture.whenStable();
  }

  const tiles = () => fixture.nativeElement.querySelectorAll('.tile') as NodeListOf<HTMLElement>;

  it('renders the empty state with an empty store', async () => {
    await create();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.empty')?.textContent).toContain('No photos or videos yet');
    expect(el.querySelector('a[href="/camera"]')?.textContent).toContain('Open camera');
    expect(tiles().length).toBe(0);
  });

  it('renders a tile per item, with a play overlay and duration on videos', async () => {
    storage.items.set([item('v1', 'video', 3), item('p1', 'photo', 2), item('p2', 'photo', 1)]);
    await create();

    expect(tiles().length).toBe(3);
    expect(fixture.nativeElement.querySelector('.empty')).toBeNull();
    const video = tiles()[0];
    expect(video.querySelector('.play')?.textContent).toContain('play_circle');
    expect(video.querySelector('.badge')?.textContent).toContain('00:12');
    expect(video.querySelector('img')?.getAttribute('loading')).toBe('lazy');
  });

  it('opens the viewer dialog when a tile is clicked', async () => {
    storage.items.set([item('p1', 'photo', 2), item('p2', 'photo', 1)]);
    await create();

    expect((await loader.getAllHarnesses(MatDialogHarness)).length).toBe(0);
    (tiles()[1].querySelector('.tile-button') as HTMLButtonElement).click();
    fixture.detectChanges();

    const dialogs = await loader.getAllHarnesses(MatDialogHarness);
    expect(dialogs.length).toBe(1);
    expect(await dialogs[0].getText()).toContain('2 / 2');
    await dialogs[0].close();
  });

  it('filters the list with the chips', async () => {
    storage.items.set([item('v1', 'video', 3), item('p1', 'photo', 2), item('p2', 'photo', 1)]);
    await create();

    const photos = await loader.getHarness(MatChipOptionHarness.with({ text: /Photos/ }));
    expect(await photos.getText()).toContain('(2)');
    await photos.select();
    expect(tiles().length).toBe(2);

    const videos = await loader.getHarness(MatChipOptionHarness.with({ text: /Videos/ }));
    await videos.select();
    expect(tiles().length).toBe(1);

    const all = await loader.getHarness(MatChipOptionHarness.with({ text: /All/ }));
    await all.select();
    expect(tiles().length).toBe(3);
  });

  it('deletes selected items after confirmation', async () => {
    storage.items.set([item('p1', 'photo', 2), item('p2', 'photo', 1)]);
    await create();

    (fixture.nativeElement.querySelector('.select-toggle') as HTMLButtonElement).click();
    fixture.detectChanges();
    (tiles()[0].querySelector('.tile-button') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.selected-count')?.textContent).toContain('1 selected');

    (fixture.nativeElement.querySelector('.delete-button') as HTMLButtonElement).click();
    const confirm = await loader.getHarness(MatDialogHarness);
    expect(await confirm.getTitleText()).toContain('Delete 1 item');
    await (await confirm.getHarness(MatButtonHarness.with({ text: 'Delete' }))).click();

    await vi.waitFor(() => expect(storage.deleteMany).toHaveBeenCalledWith(['p1']));
  });
});
