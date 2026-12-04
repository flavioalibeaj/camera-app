import { ChangeDetectionStrategy, Component, DestroyRef, inject, input, OnInit } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { MediaService } from '../../core/services/media.service';
import { LocalPreviewComponent } from '../../shared/local-preview/local-preview.component';

/**
 * TEMPORARY placeholder (Milestone 2). It only proves that the local stream
 * survives the hop from the lobby. Milestone 3 connects the two people;
 * Milestone 4 replaces this with the real room UI.
 */
@Component({
  selector: 'app-room',
  imports: [RouterLink, MatButtonModule, MatIconModule, LocalPreviewComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="wrap">
      <h1>Room <code>{{ id() }}</code></h1>
      <app-local-preview />
      <p>Connecting to the other person arrives in Milestone 3.</p>
      <a mat-stroked-button routerLink="/call"><mat-icon>arrow_back</mat-icon> Back to lobby</a>
    </div>
  `,
  styles: `
    :host {
      display: block;
      flex: 1;
      min-height: 0;
      overflow-y: auto;
    }
    .wrap {
      max-width: 720px;
      margin: 0 auto;
      padding: 16px;
      display: grid;
      gap: 16px;
      justify-items: center;
    }
    app-local-preview {
      width: 100%;
    }
    h1 {
      font: var(--mat-sys-headline-small);
      margin: 0;
    }
  `,
})
export class RoomComponent implements OnInit {
  private readonly media = inject(MediaService);
  /** From the URL `/room/:id` (bound by `withComponentInputBinding()`). */
  readonly id = input.required<string>();

  constructor() {
    // Leaving the room releases camera + mic.
    inject(DestroyRef).onDestroy(() => this.media.stopAll());
  }

  ngOnInit(): void {
    // Opened the link directly (skipped the lobby)? Start the camera here.
    if (!this.media.localStream()) void this.media.start();
  }
}
