import { effect, inject, Injectable, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { RemoteMediaState } from '../models/data-message';
import { rtcLog } from '../utils/rtc-log';
import { DataChannelService } from './data-channel.service';
import { MediaService } from './media.service';
import { RecorderService } from './recorder.service';

/**
 * Mic / camera / screen / recording, both ways, over the data channel.
 *
 * We tell the other side what we're sending as soon as the channel opens and
 * on every change; they do the same, which is how we can show "muted",
 * "camera off" or "is recording this call" for them.
 */
@Injectable({ providedIn: 'root' })
export class RemoteStateService {
  private readonly data = inject(DataChannelService);
  private readonly media = inject(MediaService);
  private readonly recorder = inject(RecorderService);

  /** The other person's mic/camera/screen/recording, as they last told us (null = unknown). */
  readonly state = signal<RemoteMediaState | null>(null);

  constructor() {
    // Ours: the FULL state every time, so a lost or late message can never
    // leave the other side believing the wrong thing for the rest of the call.
    effect(() => {
      const state: RemoteMediaState = {
        mic: this.media.micEnabled() && this.media.hasAudio(),
        cam: this.media.camEnabled() && this.media.hasVideo(),
        screen: this.media.sharing(),
        recording: this.recorder.recording(),
      };
      if (this.data.open()) untracked(() => this.data.post({ type: 'state', ...state }));
    });

    // Theirs.
    this.data.received$.pipe(takeUntilDestroyed()).subscribe((message) => {
      if (message.type !== 'state') return;
      const { mic, cam, screen, recording } = message;
      rtcLog('📡', '[state] remote', { mic, cam, screen, recording });
      this.state.set({ mic, cam, screen, recording });
    });

    // A new channel (or none): we don't know anything about them yet.
    this.data.changed$.pipe(takeUntilDestroyed()).subscribe(() => this.state.set(null));
  }

  /** Hang up: forget the other person's state. */
  reset(): void {
    this.state.set(null);
  }
}
