import { Clipboard } from '@angular/cdk/clipboard';
import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';

/** "Waiting for someone to join…" + the link to send them. */
@Component({
  selector: 'app-waiting-card',
  imports: [MatCardModule, MatButtonModule, MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <mat-card appearance="outlined" class="card">
      <mat-card-header>
        <mat-icon mat-card-avatar class="avatar" aria-hidden="true">group_add</mat-icon>
        <mat-card-title>Waiting for someone to join…</mat-card-title>
        <mat-card-subtitle>Send them this link. Only 2 people fit in a room.</mat-card-subtitle>
      </mat-card-header>
      <mat-card-content>
        <input class="link" [value]="link()" readonly aria-label="Room link" (focus)="select($event)" />
      </mat-card-content>
      <mat-card-actions align="end">
        @if (canShare) {
          <button mat-button (click)="share()"><mat-icon>share</mat-icon> Share</button>
        }
        <button mat-flat-button (click)="copy()"><mat-icon>content_copy</mat-icon> Copy link</button>
      </mat-card-actions>
    </mat-card>
  `,
  styles: `
    .card {
      max-width: 440px;
      width: calc(100vw - 32px);
    }
    .avatar {
      display: flex;
      align-items: center;
      justify-content: center;
      border-radius: 50%;
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
    }
    .link {
      width: 100%;
      box-sizing: border-box;
      padding: 12px;
      border: 1px solid var(--mat-sys-outline);
      border-radius: 8px;
      background: var(--mat-sys-surface-container-highest);
      color: var(--mat-sys-on-surface);
      font: var(--mat-sys-body-medium);
    }
    button {
      min-height: 44px;
    }
  `,
})
export class WaitingCardComponent {
  private readonly clipboard = inject(Clipboard);
  private readonly snackBar = inject(MatSnackBar);

  readonly link = input.required<string>();

  /** The Web Share API (phones, some desktops) opens the system share sheet. */
  protected readonly canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  protected copy(): void {
    const copied = this.clipboard.copy(this.link());
    this.snackBar.open(copied ? 'Link copied' : 'Copy failed, select the link instead', undefined, { duration: 2500 });
  }

  protected async share(): Promise<void> {
    try {
      await navigator.share({ title: 'Join my video call', url: this.link() });
    } catch {
      /* the user closed the share sheet: nothing to do */
    }
  }

  protected select(event: FocusEvent): void {
    (event.target as HTMLInputElement).select();
  }
}
