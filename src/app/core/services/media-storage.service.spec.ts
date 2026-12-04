import 'fake-indexeddb/auto';
import { TestBed } from '@angular/core/testing';
import { IDBFactory } from 'fake-indexeddb';
import { MediaStorageService } from './media-storage.service';
import { ThumbnailService } from './thumbnail.service';

const THUMB = 'data:image/jpeg;base64,THUMB';

class FakeThumbnailService {
  fromImage = vi.fn(async () => THUMB);
  fromVideo = vi.fn(async () => ({ thumbnail: THUMB, duration: 3.5, width: 640, height: 480 }));
}

function blob(bytes: number, type: string): Blob {
  return new Blob([new Uint8Array(bytes)], { type });
}

describe('MediaStorageService', () => {
  let service: MediaStorageService;

  beforeEach(() => {
    // Fresh, empty database for every test.
    globalThis.indexedDB = new IDBFactory();
    vi.stubGlobal('navigator', {
      ...navigator,
      storage: {
        estimate: vi.fn(async () => ({ usage: 1024, quota: 4096 })),
        persist: vi.fn(async () => true),
        persisted: vi.fn(async () => false),
      },
    });

    TestBed.configureTestingModule({
      providers: [{ provide: ThumbnailService, useClass: FakeThumbnailService }],
    });
    service = TestBed.inject(MediaStorageService);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('save stores and returns an item with the correct type, size and id', async () => {
    const item = await service.save(blob(10, 'image/jpeg'), 'photo', { width: 4, height: 3 });

    expect(item.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(item.type).toBe('photo');
    expect(item.size).toBe(10);
    expect(item.mimeType).toBe('image/jpeg');
    expect(item.thumbnail).toBe(THUMB);
    expect(item.width).toBe(4);

    const stored = await service.getById(item.id);
    expect(stored?.id).toBe(item.id);
    expect(stored?.type).toBe('photo');
    expect(stored?.size).toBe(10);
  });

  it('save uses the video thumbnail metadata for videos', async () => {
    const item = await service.save(blob(20, 'video/webm'), 'video', { duration: 1 });
    expect(item.type).toBe('video');
    expect(item.duration).toBe(3.5);
    expect(item.width).toBe(640);
    expect(item.height).toBe(480);
  });

  it('getById returns undefined for unknown ids', async () => {
    expect(await service.getById('nope')).toBeUndefined();
  });

  it('getAll returns items newest first and respects the filter', async () => {
    const a = await service.save(blob(1, 'image/jpeg'), 'photo', { createdAt: 1000 });
    const b = await service.save(blob(2, 'video/webm'), 'video', { createdAt: 3000 });
    const c = await service.save(blob(3, 'image/jpeg'), 'photo', { createdAt: 2000 });

    expect((await service.getAll()).map((i) => i.id)).toEqual([b.id, c.id, a.id]);
    expect((await service.getAll('photo')).map((i) => i.id)).toEqual([c.id, a.id]);
    expect((await service.getAll('video')).map((i) => i.id)).toEqual([b.id]);
  });

  it('delete removes one item', async () => {
    const a = await service.save(blob(1, 'image/jpeg'), 'photo');
    const b = await service.save(blob(1, 'image/jpeg'), 'photo');

    await service.delete(a.id);

    expect(await service.getById(a.id)).toBeUndefined();
    expect((await service.getAll()).map((i) => i.id)).toEqual([b.id]);
  });

  it('deleteMany removes several items', async () => {
    const a = await service.save(blob(1, 'image/jpeg'), 'photo', { createdAt: 1 });
    const b = await service.save(blob(1, 'image/jpeg'), 'photo', { createdAt: 2 });
    const c = await service.save(blob(1, 'image/jpeg'), 'photo', { createdAt: 3 });

    await service.deleteMany([a.id, c.id]);

    expect((await service.getAll()).map((i) => i.id)).toEqual([b.id]);
  });

  it('restore puts deleted items back unchanged', async () => {
    const a = await service.save(blob(5, 'image/jpeg'), 'photo');
    await service.delete(a.id);
    await service.restore([a]);

    const restored = await service.getById(a.id);
    expect(restored?.createdAt).toBe(a.createdAt);
    expect(service.items().map((i) => i.id)).toEqual([a.id]);
  });

  it('clearAll empties the store', async () => {
    await service.save(blob(1, 'image/jpeg'), 'photo');
    await service.save(blob(1, 'video/webm'), 'video');

    await service.clearAll();

    expect(await service.getAll()).toEqual([]);
    expect(service.items()).toEqual([]);
  });

  it('updates the items signal after save and delete', async () => {
    expect(service.items()).toEqual([]);

    const a = await service.save(blob(1, 'image/jpeg'), 'photo', { createdAt: 1 });
    expect(service.items().map((i) => i.id)).toEqual([a.id]);

    const b = await service.save(blob(1, 'image/jpeg'), 'photo', { createdAt: 2 });
    expect(service.items().map((i) => i.id)).toEqual([b.id, a.id]);

    await service.delete(b.id);
    expect(service.items().map((i) => i.id)).toEqual([a.id]);
  });

  it('updates usage after save and requests persistence once', async () => {
    await service.save(blob(1, 'image/jpeg'), 'photo');
    await service.save(blob(1, 'image/jpeg'), 'photo');

    expect(service.usage()).toEqual({ usage: 1024, quota: 4096, percent: 25 });
    expect(navigator.storage.persist).toHaveBeenCalledTimes(1);
  });
});
