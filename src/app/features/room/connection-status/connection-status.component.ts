import { ChangeDetectionStrategy, Component, computed, HostListener, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { CallService } from '../../../core/services/call.service';
import { PeerConnectionService } from '../../../core/services/peer-connection.service';
import { CandidateType } from '../../../core/utils/rtc-stats.util';

/** Above this round-trip time, talking over each other starts: "Poor connection". */
export const POOR_RTT_MS = 400;

type Tone = 'pending' | 'good' | 'warn' | 'bad';

/** Status chip (top right of the call) that opens a panel with the live getStats() numbers. */
@Component({
  selector: 'app-connection-status',
  imports: [MatButtonModule, MatCardModule, MatIconModule, MatProgressSpinnerModule, MatSlideToggleModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './connection-status.component.html',
  styleUrl: './connection-status.component.scss',
})
export class ConnectionStatusComponent {
  private readonly call = inject(CallService);
  protected readonly peer = inject(PeerConnectionService);

  protected readonly open = signal(false);
  protected readonly stats = this.peer.stats;

  protected readonly status = computed<{ label: string; tone: Tone } | null>(() => {
    switch (this.call.state()) {
      case 'connecting':
        return { label: 'Connecting…', tone: 'pending' };
      case 'reconnecting':
        return { label: 'Reconnecting…', tone: 'bad' };
      case 'in-call': {
        const rtt = this.stats()?.roundTripTimeMs;
        return rtt != null && rtt > POOR_RTT_MS ? { label: 'Poor connection', tone: 'warn' } : { label: 'Connected', tone: 'good' };
      }
      default:
        return null;
    }
  });

  protected readonly path = computed(() => {
    const s = this.stats();
    if (!s?.candidateType) return { label: 'Not chosen yet', help: 'ICE is still testing network paths.' };
    const types: (CandidateType | null)[] = [s.candidateType, s.remoteCandidateType];
    const label = `${s.candidateType} ↔ ${s.remoteCandidateType ?? '?'}`;
    if (types.includes('relay')) return { label, help: 'Relayed through a TURN server.' };
    if (types.includes('srflx') || types.includes('prflx'))
      return { label, help: "Direct, through your routers' public addresses (found with STUN)." };
    return { label, help: 'Direct, on the same network.' };
  });

  protected readonly video = computed(() => {
    const s = this.stats();
    if (!s?.frameWidth || !s.frameHeight) return '–';
    return `${s.frameWidth}×${s.frameHeight}${s.fps != null ? ` @ ${s.fps} fps` : ''}`;
  });

  protected toggle(): void {
    this.open.update((v) => !v);
  }

  @HostListener('document:keydown.escape')
  protected close(): void {
    this.open.set(false);
  }
}
