import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ChatEntry, ChatService } from '../../../core/services/chat.service';
import { SwipeDirective } from '../../../shared/swipe/swipe.directive';

/** A pop-up disappears by itself after this long. */
export const TOAST_MS = 5000;
/** At most this many at once: a new one pushes out the oldest. */
export const MAX_TOASTS = 3;
/** Drag a pop-up this far sideways to dismiss it. */
export const SWIPE_DISMISS_PX = 80;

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
  imports: [SwipeDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './chat-toasts.component.html',
  styleUrl: './chat-toasts.component.scss',
})
export class ChatToastsComponent {
  protected readonly chat = inject(ChatService);

  protected readonly Math = Math;
  protected readonly swipeDismiss = SWIPE_DISMISS_PX;
  protected readonly toasts = signal<Toast[]>([]);
  /** The pop-up being dragged, and how far. */
  protected readonly drag = signal<{ id: string; dx: number } | null>(null);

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

  /** Keyboard (Enter / Space): open the chat. A tap is the swipe directive's `tapped`. */
  protected onClick(event: MouseEvent): void {
    if (event.detail === 0) this.chat.openPanel();
  }

  private show(entry: ChatEntry): void {
    const toast: Toast = { entry, timer: setTimeout(() => this.dismiss(entry.id), TOAST_MS) };
    const list = [...this.toasts(), toast];
    // Too many: the oldest make room.
    for (const old of list.splice(0, Math.max(0, list.length - MAX_TOASTS))) clearTimeout(old.timer);
    this.toasts.set(list);
  }

  protected dismiss(id: string): void {
    const toast = this.toasts().find((t) => t.entry.id === id);
    if (!toast) return;
    clearTimeout(toast.timer);
    this.toasts.update((list) => list.filter((t) => t !== toast));
  }

  /** Held / being dragged: don't vanish from under the finger. */
  protected stopTimer(id: string): void {
    const toast = this.toasts().find((t) => t.entry.id === id);
    if (toast) clearTimeout(toast.timer);
  }

  /** Let go without dismissing: it snaps back and stays a bit longer. */
  protected restartTimer(id: string): void {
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
