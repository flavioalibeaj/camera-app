import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, input, OnInit, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDividerModule } from '@angular/material/divider';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { Router } from '@angular/router';
import { map } from 'rxjs';
import { MediaService } from '../../core/services/media.service';
import { MAX_NAME_LENGTH, readStoredName, storeName } from '../../core/utils/display-name.util';
import { generateRoomId, parseRoomCode } from '../../core/utils/room-id.util';
import { LocalPreviewComponent } from '../../shared/local-preview/local-preview.component';
import { PermissionCardComponent } from '../../shared/permission-card/permission-card.component';

/**
 * The "green room": check your camera and mic, pick a name, then start or
 * join a call. The local stream started here is handed over to the room.
 */
@Component({
  selector: 'app-lobby',
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatCardModule,
    MatDividerModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    LocalPreviewComponent,
    PermissionCardComponent,
  ],
  templateUrl: './lobby.component.html',
  styleUrl: './lobby.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LobbyComponent implements OnInit {
  protected readonly media = inject(MediaService);
  private readonly router = inject(Router);

  protected readonly maxNameLength = MAX_NAME_LENGTH;
  protected readonly name = new FormControl(readStoredName(), {
    nonNullable: true,
    // /\S/ = at least one non-space character, so "   " is not a name.
    validators: [Validators.required, Validators.maxLength(MAX_NAME_LENGTH), Validators.pattern(/\S/)],
  });
  /** `?code=abc-defg-hij` (from a room link opened without a name, or after hanging up). */
  readonly code = input<string>();
  protected readonly codeControl = new FormControl('', { nonNullable: true });

  protected readonly nameValid = toSignal(this.name.statusChanges.pipe(map((s) => s === 'VALID')), {
    initialValue: this.name.valid,
  });
  /** A signal, so the zoneless OnPush template updates when the code is set from code. */
  protected readonly codeValue = toSignal(this.codeControl.valueChanges, { initialValue: '' });
  protected readonly codeError = signal(false);

  /** True once we navigate to a room: the stream must keep running for the call. */
  private handingOff = false;

  constructor() {
    // Pre-fill "Join with code" from `?code=` (bound by withComponentInputBinding()).
    effect(() => {
      const code = this.code();
      if (code) this.codeControl.setValue(code);
    });

    inject(DestroyRef).onDestroy(() => {
      // Leaving for anywhere but a room (gallery, camera…): release the camera
      // so its light turns off.
      if (!this.handingOff) this.media.stopAll();
    });
  }

  ngOnInit(): void {
    if (!this.media.localStream()) void this.media.start();
  }

  protected retry(): void {
    void this.media.start();
  }

  protected newCall(): void {
    this.enterRoom(generateRoomId());
  }

  protected join(event?: Event): void {
    event?.preventDefault(); // stay on the page: we navigate with the router instead
    const roomId = parseRoomCode(this.codeControl.value);
    this.codeError.set(!roomId);
    if (roomId) this.enterRoom(roomId);
  }

  private enterRoom(roomId: string): void {
    if (this.name.invalid) return;
    storeName(this.name.value);
    this.handingOff = true;
    void this.router.navigate(['/room', roomId]).then((ok) => {
      if (!ok) this.handingOff = false;
    });
  }
}
