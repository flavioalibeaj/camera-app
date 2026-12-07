import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ChatEntry, ChatService } from '../../../core/services/chat.service';

/** A pop-up disappears by itself after this long. */
export const TOAST_MS = 5000;
/** At most this many at once: a new one pushes out the oldest. */
export const MAX_TOASTS = 3;
/** Drag a pop-up this far sideways to dismiss it. */
export const SWIPE_DISMISS_PX = 80;
/** Less movement than this is a tap (opens the chat), not a drag. */
const TAP_SLOP_PX = 6;

interface Toast {
  entry: ChatEntry;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * New chat messages popping up over the video while the chat is closed, so
 * you can read them without leaving the call. Each goes away by itself after
 * TOAST_MS, or swipe it sideways; tap it to open the chat.
 */
@Component({
  selector: 'app-chat-toasts',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- The chat itself is hidden while closed, so this is what screen readers announce. -->
    <div class="stack" aria-live="polite">
      @for (toast of toasts(); track toast.entry.id) {
        @let m = toast.entry;
        @let dx = drag()?.id === m.id ? drag()!.dx : 0;
        <button
          type="button"
          class="toast"
          [class.dragging]="dx !== 0"
          [style.transform]="dx ? 'translateX(' + dx + 'px)' : null"
          [style.opacity]="dx ? 1 - Math.min(Math.abs(dx) / (swipeDismiss * 1.5), 0.8) : null"
          [attr.aria-label]="m.from + ': ' + m.text + '. Open the chat.'"
          (pointerdown)="onPointerDown($event, m.id)"
          (pointermove)="onPointerMove($event)"
          (pointerup)="onPointerUp(m.id)"
          (pointercancel)="onPointerCancel()"
          (click)="onClick($event)"
        >
          <span class="from">{{ m.from }}</span>
          <!-- {{ }} escapes HTML: a message can never inject markup. -->
          <span class="text">{{ m.text }}</span>
        </button>
      }
    </div>
  `,
  styles: `
    .stack {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
    }

    .toast {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 2px;
      width: min(360px, calc(100vw - 24px));
      padding: 10px 14px;
      border: 0;
      border-radius: 14px;
      background: rgb(32 32 32 / 85%);
      backdrop-filter: blur(8px);
      color: #fff;
      text-align: start;
      font: inherit;
      box-shadow: 0 2px 12px rgb(0 0 0 / 40%);
      cursor: pointer;
      pointer-events: auto; // the column around it lets clicks through to the video
      touch-action: none; // horizontal drags are ours
      user-select: none;
      transition:
        transform 200ms,
        opacity 200ms;
      animation: toast-in 200ms ease-out;

      &.dragging {
        transition: none; // follow the finger exactly
      }
    }

    .from {
      font: var(--mat-sys-label-large);
      font-weight: 600;
    }

    .text {
      font: var(--mat-sys-body-medium);
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      overflow: hidden;
      display: -webkit-box;
      -webkit-line-clamp: 3;
      -webkit-box-orient: vertical;
    }

    @keyframes toast-in {
      from {
        opacity: 0;
        transform: translateY(-8px);
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .toast {
        animation: none;
      }
    }
  `,
})
export class ChatToastsComponent {
  private readonly chat = inject(ChatService);

  protected readonly Math = Math;
  protected readonly swipeDismiss = SWIPE_DISMISS_PX;
  protected readonly toasts = signal<Toast[]>([]);
  /** The pop-up being dragged, and how far. */
  protected readonly drag = signal<{ id: string; dx: number } | null>(null);
  private dragStart: { id: string; x: number; pointerId: number } | null = null;

  constructor() {
    this.chat.received$.pipe(takeUntilDestroyed()).subscribe((entry) => {
      if (!this.chat.panelOpen()) this.show(entry);
    });

    // Opening the chat shows everything anyway.
    effect(() => {
      if (this.chat.panelOpen()) untracked(() => this.clear());
    });

    inject(DestroyRef).onDestroy(() => this.clear());
  }

  protected onPointerDown(event: PointerEvent, id: string): void {
    this.dragStart = { id, x: event.clientX, pointerId: event.pointerId };
    (event.target as Element).setPointerCapture?.(event.pointerId);
    // Held / being dragged: don't vanish from under the finger.
    this.stopTimer(id);
  }

  protected onPointerMove(event: PointerEvent): void {
    const start = this.dragStart;
    if (!start || event.pointerId !== start.pointerId) return;
    const dx = event.clientX - start.x;
    if (Math.abs(dx) >= TAP_SLOP_PX || this.drag()) this.drag.set({ id: start.id, dx });
  }

  protected onPointerUp(id: string): void {
    const dx = this.drag()?.dx ?? 0;
    this.dragStart = null;
    this.drag.set(null);
    if (Math.abs(dx) >= SWIPE_DISMISS_PX) {
      this.dismiss(id);
    } else if (Math.abs(dx) < TAP_SLOP_PX) {
      this.chat.openPanel(); // a tap: read it in the chat (this clears the pop-ups)
    } else {
      this.restartTimer(id); // let go too early: it snaps back and stays a bit longer
    }
  }

  /** Keyboard (Enter / Space): open the chat. Pointer taps are handled in onPointerUp. */
  protected onClick(event: MouseEvent): void {
    if (event.detail === 0) this.chat.openPanel();
  }

  protected onPointerCancel(): void {
    const id = this.dragStart?.id;
    this.dragStart = null;
    this.drag.set(null);
    if (id) this.restartTimer(id);
  }

  private show(entry: ChatEntry): void {
    const toast: Toast = { entry, timer: setTimeout(() => this.dismiss(entry.id), TOAST_MS) };
    const list = [...this.toasts(), toast];
    // Too many: the oldest make room.
    for (const old of list.splice(0, Math.max(0, list.length - MAX_TOASTS))) clearTimeout(old.timer);
    this.toasts.set(list);
  }

  private dismiss(id: string): void {
    const toast = this.toasts().find((t) => t.entry.id === id);
    if (!toast) return;
    clearTimeout(toast.timer);
    this.toasts.update((list) => list.filter((t) => t !== toast));
  }

  private stopTimer(id: string): void {
    const toast = this.toasts().find((t) => t.entry.id === id);
    if (toast) clearTimeout(toast.timer);
  }

  private restartTimer(id: string): void {
    const toast = this.toasts().find((t) => t.entry.id === id);
    if (!toast) return;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => this.dismiss(id), TOAST_MS);
  }

  private clear(): void {
    for (const toast of this.toasts()) clearTimeout(toast.timer);
    this.toasts.set([]);
  }
}
