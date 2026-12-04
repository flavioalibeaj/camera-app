import { inject, Injectable, signal } from '@angular/core';
import { DBSchema, IDBPDatabase, openDB } from 'idb';
import { v4 as uuidv4 } from 'uuid';
import { MediaItem, MediaMeta, MediaType, StorageUsage } from '../models/media-item.model';
import { ThumbnailService } from './thumbnail.service';

export const DB_NAME = 'camera-app-db';
export const DB_VERSION = 1;
const STORE = 'media';
const INDEX = 'by-createdAt';

interface CameraDB extends DBSchema {
  media: {
    key: string;
    value: MediaItem;
    indexes: { 'by-createdAt': number };
  };
}

/** Stores photos and videos locally in IndexedDB. */
@Injectable({ providedIn: 'root' })
export class MediaStorageService {
  private readonly thumbnails = inject(ThumbnailService);
  private dbPromise: Promise<IDBPDatabase<CameraDB>> | null = null;
  private persistenceRequested = false;

  /** All items, newest first. Updated after every write. */
  readonly items = signal<MediaItem[]>([]);
  readonly usage = signal<StorageUsage | null>(null);

  private db(): Promise<IDBPDatabase<CameraDB>> {
    this.dbPromise ??= openDB<CameraDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        const store = db.createObjectStore(STORE, { keyPath: 'id' });
        store.createIndex(INDEX, 'createdAt');
      },
    });
    return this.dbPromise;
  }

  async save(blob: Blob, type: MediaType, meta: MediaMeta = {}): Promise<MediaItem> {
    let thumbnail = '';
    let width = meta.width;
    let height = meta.height;
    let duration = meta.duration;
    try {
      if (type === 'photo') {
        thumbnail = await this.thumbnails.fromImage(blob);
      } else {
        const info = await this.thumbnails.fromVideo(blob);
        thumbnail = info.thumbnail;
        width ??= info.width || undefined;
        height ??= info.height || undefined;
        // Prefer the decoded duration; fall back to the recorder's wall-clock measurement.
        duration = info.duration > 0 ? info.duration : duration;
      }
    } catch (err) {
      // A missing thumbnail must never lose the capture itself.
      console.warn('Thumbnail generation failed', err);
    }

    const item: MediaItem = {
      id: newId(),
      type,
      mimeType: meta.mimeType || blob.type || (type === 'photo' ? 'image/jpeg' : 'video/webm'),
      blob,
      thumbnail,
      size: blob.size,
      width,
      height,
      duration: type === 'video' ? duration : undefined,
      createdAt: meta.createdAt ?? Date.now(),
    };

    const db = await this.db();
    await db.put(STORE, item);
    if (!this.persistenceRequested) {
      void this.requestPersistence();
    }
    await this.afterWrite();
    return item;
  }

  /** Items sorted newest first, optionally filtered by type. */
  async getAll(filter?: MediaType): Promise<MediaItem[]> {
    const db = await this.db();
    const all = await db.getAllFromIndex(STORE, INDEX);
    all.reverse();
    return filter ? all.filter((i) => i.type === filter) : all;
  }

  async getById(id: string): Promise<MediaItem | undefined> {
    const db = await this.db();
    return db.get(STORE, id);
  }

  async delete(id: string): Promise<void> {
    const db = await this.db();
    await db.delete(STORE, id);
    await this.afterWrite();
  }

  async deleteMany(ids: readonly string[]): Promise<void> {
    const db = await this.db();
    const tx = db.transaction(STORE, 'readwrite');
    await Promise.all([...ids.map((id) => tx.store.delete(id)), tx.done]);
    await this.afterWrite();
  }

  /** Puts previously deleted items back unchanged (used by "Undo"). */
  async restore(items: readonly MediaItem[]): Promise<void> {
    const db = await this.db();
    const tx = db.transaction(STORE, 'readwrite');
    await Promise.all([...items.map((item) => tx.store.put(item)), tx.done]);
    await this.afterWrite();
  }

  async clearAll(): Promise<void> {
    const db = await this.db();
    await db.clear(STORE);
    await this.afterWrite();
  }

  async refresh(): Promise<void> {
    this.items.set(await this.getAll());
  }

  async getUsage(): Promise<StorageUsage | null> {
    if (typeof navigator === 'undefined' || !navigator.storage?.estimate) return null;
    try {
      const { usage = 0, quota = 0 } = await navigator.storage.estimate();
      const percent = quota > 0 ? Math.min(100, (usage / quota) * 100) : 0;
      return { usage, quota, percent };
    } catch {
      return null;
    }
  }

  async updateUsage(): Promise<void> {
    this.usage.set(await this.getUsage());
  }

  /** Asks the browser not to evict our data. Only called once. */
  async requestPersistence(): Promise<boolean> {
    if (this.persistenceRequested) return false;
    this.persistenceRequested = true;
    try {
      if (!navigator.storage?.persist) return false;
      if (await navigator.storage.persisted?.()) return true;
      return await navigator.storage.persist();
    } catch {
      return false;
    }
  }

  private async afterWrite(): Promise<void> {
    await Promise.all([this.refresh(), this.updateUsage()]);
  }
}

function newId(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : uuidv4();
}
