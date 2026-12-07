import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import type { CallState } from '../../../core/services/call.service';
import type { CameraError } from '../../../core/services/camera.service';
import { PermissionCardComponent } from '../../../shared/permission-card/permission-card.component';
import { WaitingCardComponent } from '../waiting-card/waiting-card.component';

/**
 * What the room shows over the video for each call state: a broken link,
 * "Starting your camera…", the waiting card with the link to share,
 * "Connecting…", "Reconnecting…", "left", "room full" or a camera error.
 * In a call it shows nothing: the video says it all.
 */
@Component({
  selector: 'app-room-state',
  imports: [NgTemplateOutlet, MatButtonModule, MatCardModule, MatProgressSpinnerModule, PermissionCardComponent, WaitingCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './room-state.component.html',
  styleUrl: './room-state.component.scss',
})
export class RoomStateComponent {
  /** The room code from the URL was valid. */
  readonly validRoom = input(true);
  readonly state = input.required<CallState>();
  /** The room link to share while waiting. */
  readonly link = input('');
  /** "Bob" or "The other person". */
  readonly peerLabel = input('The other person');
  readonly cameraError = input<CameraError | null>(null);

  readonly backToLobby = output<void>();
  /** Try the camera (and the call) again. */
  readonly retry = output<void>();
}
