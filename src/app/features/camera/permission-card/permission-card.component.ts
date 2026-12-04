import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { CameraError, CameraPermission } from '../../../core/services/camera.service';

interface CardContent {
  icon: string;
  title: string;
  body: string;
  steps?: string[];
  action?: string;
}

/** Explains why the camera is unavailable and offers a retry. */
@Component({
  selector: 'app-permission-card',
  imports: [MatCardModule, MatButtonModule, MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <mat-card class="card" appearance="outlined" role="alert">
      <mat-card-header>
        <mat-icon mat-card-avatar class="avatar" aria-hidden="true">{{ content().icon }}</mat-icon>
        <mat-card-title>{{ content().title }}</mat-card-title>
      </mat-card-header>
      <mat-card-content>
        <p>{{ content().body }}</p>
        @if (content().steps; as steps) {
          <ol>
            @for (step of steps; track $index) {
              <li>{{ step }}</li>
            }
          </ol>
        }
      </mat-card-content>
      @if (content().action; as action) {
        <mat-card-actions align="end">
          <button mat-flat-button (click)="retry.emit()">{{ action }}</button>
        </mat-card-actions>
      }
    </mat-card>
  `,
  styles: `
    :host {
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
      height: 100%;
    }
    .card {
      max-width: 440px;
      width: 100%;
    }
    .avatar {
      display: flex;
      align-items: center;
      justify-content: center;
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
      border-radius: 50%;
    }
    ol {
      padding-left: 20px;
      margin: 0;
    }
    li {
      margin-bottom: 4px;
    }
    button {
      min-height: 48px;
    }
  `,
})
export class PermissionCardComponent {
  readonly error = input<CameraError | null>(null);
  readonly permission = input<CameraPermission>('prompt');
  readonly retry = output<void>();

  protected readonly content = computed<CardContent>(() => {
    const error = this.error() ?? (this.permission() === 'denied' ? 'permission-denied' : null);
    switch (error) {
      case 'permission-denied':
        return {
          icon: 'no_photography',
          title: 'Camera access is blocked',
          body: 'This browser was told not to let the app use the camera. To turn it back on:',
          steps: [
            'Tap the lock or settings icon next to the address bar.',
            'Open "Site settings" (or "Permissions").',
            'Set Camera and Microphone to "Allow".',
            'Come back here and tap "Grant access".',
          ],
          action: 'Grant access',
        };
      case 'insecure-context':
        return {
          icon: 'lock',
          title: 'A secure connection is required',
          body:
            'Browsers only allow camera access over HTTPS or on localhost. ' +
            'Open this app with an https:// address (for example "ng serve --ssl") and try again.',
        };
      case 'unsupported':
        return {
          icon: 'videocam_off',
          title: 'Camera not supported',
          body: 'This browser does not support camera access. Try a recent version of Chrome, Edge, Firefox or Safari.',
        };
      case 'no-camera':
        return {
          icon: 'videocam_off',
          title: 'No camera found',
          body: 'No camera matching the requested settings was found. Connect a camera or lower the resolution, then try again.',
          action: 'Grant access',
        };
      case 'unknown':
        return {
          icon: 'error',
          title: 'Could not start the camera',
          body: 'The camera may be in use by another app. Close other apps that use the camera and try again.',
          action: 'Grant access',
        };
      default:
        return {
          icon: 'photo_camera',
          title: 'Allow camera access',
          body: 'The app needs your camera (and microphone for videos). Everything you capture stays on this device.',
          action: 'Grant access',
        };
    }
  });
}
