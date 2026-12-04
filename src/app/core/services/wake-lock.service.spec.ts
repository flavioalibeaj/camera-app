import { TestBed } from '@angular/core/testing';
import { WakeLockService } from './wake-lock.service';

class FakeSentinel extends EventTarget {
  released = false;
  release = vi.fn(async () => {
    this.released = true;
    this.dispatchEvent(new Event('release'));
  });
}

describe('WakeLockService', () => {
  let request: ReturnType<typeof vi.fn>;
  let sentinels: FakeSentinel[];
  let visibility: DocumentVisibilityState;

  function setup(withApi = true): WakeLockService {
    vi.stubGlobal('navigator', withApi ? { wakeLock: { request } } : {});
    TestBed.configureTestingModule({});
    return TestBed.inject(WakeLockService);
  }

  function setVisibility(state: DocumentVisibilityState): void {
    visibility = state;
    document.dispatchEvent(new Event('visibilitychange'));
  }

  beforeEach(() => {
    sentinels = [];
    request = vi.fn(async () => {
      const s = new FakeSentinel();
      sentinels.push(s);
      return s;
    });
    visibility = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('acquire() requests a screen wake lock (once)', async () => {
    const lock = setup();
    await lock.acquire();
    await lock.acquire();

    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith('screen');
  });

  it('release() lets the screen sleep again', async () => {
    const lock = setup();
    await lock.acquire();
    await lock.release();

    expect(sentinels[0].released).toBe(true);
  });

  it('asks again when the tab comes back, while still wanted', async () => {
    const lock = setup();
    await lock.acquire();

    // The browser drops the lock when the tab is hidden…
    await sentinels[0].release();
    setVisibility('hidden');
    // …and we request a new one when it is visible again.
    setVisibility('visible');
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(2));

    await lock.release();
    setVisibility('hidden');
    setVisibility('visible');
    await Promise.resolve();
    expect(request).toHaveBeenCalledTimes(2); // not wanted any more
  });

  it('does nothing in browsers without the API', async () => {
    const lock = setup(false);
    await expect(lock.acquire()).resolves.toBeUndefined();
    await expect(lock.release()).resolves.toBeUndefined();
  });

  it('swallows a refused request', async () => {
    request.mockRejectedValueOnce(Object.assign(new Error('denied'), { name: 'NotAllowedError' }));
    const lock = setup();

    await expect(lock.acquire()).resolves.toBeUndefined();
  });
});
