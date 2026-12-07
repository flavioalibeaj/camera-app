import { CdkDrag } from '@angular/cdk/drag-drop';
import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

/**
 * The other person's video in a small floating window, shown over the chat
 * on a phone (where the chat covers the call), like WhatsApp. Drag it out of
 * the way; tap it to go back to the call.
 *
 * Muted: the big (hidden) video behind the chat still plays their audio.
 */
@Component({
  selector: 'app-remote-mini',
  changeDetection: ChangeDetectionStrategy.OnPush,
  hostDirectives: [{ directive: CdkDrag, inputs: ['cdkDragBoundary'] }],
  templateUrl: './remote-mini.component.html',
  styleUrl: './remote-mini.component.scss',
})
export class RemoteMiniComponent {
  readonly stream = input<MediaStream | null>(null);
  /** Their camera is off: show their initial instead of a black box. */
  readonly camOff = input(false);
  /** They share a screen: show all of it, never cropped. */
  readonly sharing = input(false);
  readonly name = input('the other person');
  readonly initial = input('?');

  /** Tapped (not dragged): go back to the call. */
  readonly back = output<void>();

  /** A drag ends with a click; that one mustn't count as a tap. */
  private dragged = false;

  constructor() {
    inject(CdkDrag)
      .started.pipe(takeUntilDestroyed())
      .subscribe(() => (this.dragged = true));
  }

  protected clicked(): void {
    if (this.dragged) {
      this.dragged = false;
      return;
    }
    this.back.emit();
  }
}
