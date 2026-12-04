import { DestroyRef, inject, Injectable } from '@angular/core';

/**
 * Keeps the screen on during a call (Screen Wake Lock API).
 *
 * Phones dim and lock after ~30 s without touches. On many phones that
 * pauses the camera, and the other person sees a frozen picture or the call
 * drops. A "screen" wake lock asks the OS to keep the display awake.
 *
 * The browser drops the lock by itself whenever the tab is hidden (switching
 * apps, locking the phone), so we ask again when the tab becomes visible.
 * Unsupported browsers simply keep their normal sleep behaviour.
 */
@Injectable({ providedIn: 'root' })
export class WakeLockService {
  private sentinel: WakeLockSentinel | null = null;
  /** Whether a lock should be held (survives the browser releasing it). */
  private wanted = false;

  private readonly onVisibilityChange = () => {
    if (this.wanted && document.visibilityState === 'visible') void this.request();
  };

  constructor() {
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    inject(DestroyRef).onDestroy(() => {
      document.removeEventListener('visibilitychange', this.onVisibilityChange);
      void this.release();
    });
  }

  async acquire(): Promise<void> {
    if (this.wanted) return;
    this.wanted = true;
    await this.request();
  }

  async release(): Promise<void> {
    this.wanted = false;
    const sentinel = this.sentinel;
    this.sentinel = null;
    try {
      await sentinel?.release();
    } catch {
      /* already released */
    }
  }

  private async request(): Promise<void> {
    if (typeof navigator === 'undefined' || !('wakeLock' in navigator) || this.sentinel) return;
    try {
      const sentinel = await navigator.wakeLock.request('screen');
      if (!this.wanted) {
        // released while the request was pending
        await sentinel.release();
        return;
      }
      this.sentinel = sentinel;
      sentinel.addEventListener('release', () => {
        if (this.sentinel === sentinel) this.sentinel = null;
      });
    } catch {
      // NotAllowedError: e.g. battery saver, or the tab isn't visible. Not fatal.
    }
  }
}
