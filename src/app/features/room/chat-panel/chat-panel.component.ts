import { DatePipe } from '@angular/common';
import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatTooltipModule } from '@angular/material/tooltip';
import { CallService } from '../../../core/services/call.service';
import { ChatEntry, ChatService, MessageStatus } from '../../../core/services/chat.service';
import type { ReplyQuote } from '../../../core/models/data-message';
import { MAX_CHAT_LENGTH } from '../../../core/utils/data-message.util';

/** Swipe a message this far right to reply to it (touch). */
export const SWIPE_REPLY_PX = 56;
const SWIPE_MAX_PX = 72;
/** How long a message stays highlighted after jumping to it from a quote. */
export const FLASH_MS = 1500;

/**
 * Back-to-back messages from the same person in the same minute form a group:
 * their name shows once above it, the time once on its last bubble.
 */
function sameGroup(a: ChatEntry | undefined, b: ChatEntry | undefined): boolean {
  return !!a && !!b && a.mine === b.mine && Math.floor(a.sentAt / 60_000) === Math.floor(b.sentAt / 60_000);
}

/** Chat side panel: message list + composer. Messages travel over the data channel. */
@Component({
  selector: 'app-chat-panel',
  imports: [DatePipe, MatButtonModule, MatFormFieldModule, MatIconModule, MatInputModule, MatTooltipModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './chat-panel.component.html',
  styleUrl: './chat-panel.component.scss',
})
export class ChatPanelComponent {
  protected readonly chat = inject(ChatService);
  private readonly call = inject(CallService);

  protected readonly max = MAX_CHAT_LENGTH;
  protected readonly draft = signal('');
  protected readonly canSend = computed(() => this.chat.channelOpen() && this.draft().trim().length > 0);
  protected readonly peerLabel = computed(() => this.call.peerName() ?? 'the other person');
  protected readonly rows = computed(() =>
    this.chat.messages().map((m, i, list) => ({
      m,
      first: !sameGroup(list[i - 1], m),
      last: !sameGroup(m, list[i + 1]),
    })),
  );
  /** The message being answered (cleared by itself if it disappears, e.g. a new call). */
  private readonly replyingToId = signal<string | null>(null);
  protected readonly replyTarget = computed(() => {
    const id = this.replyingToId();
    return id ? (this.chat.messages().find((m) => m.id === id) ?? null) : null;
  });
  private readonly mineIds = computed(() => new Set(this.chat.messages().filter((m) => m.mine).map((m) => m.id)));
  /** The message just jumped to from a quote, briefly highlighted. */
  protected readonly flashId = signal<string | null>(null);
  /** The message being swiped right (touch), and how far. */
  protected readonly swipe = signal<{ id: string; dx: number } | null>(null);
  private swipeStart: { id: string; x: number; y: number; pointerId: number } | null = null;
  private flashTimer: ReturnType<typeof setTimeout> | undefined;

  protected readonly typingLabel = computed(() => `${this.call.peerName() ?? 'The other person'} is typing…`);

  /** The tick shown under my messages: ✓ sent, ✓✓ delivered, blue ✓✓ read. */
  protected readonly statusIcon: Record<MessageStatus, { icon: string; label: string }> = {
    sent: { icon: 'done', label: 'Sent' },
    delivered: { icon: 'done_all', label: 'Delivered' },
    read: { icon: 'done_all', label: 'Read' },
  };

  private readonly list = viewChild.required<ElementRef<HTMLElement>>('list');
  private readonly input = viewChild.required<ElementRef<HTMLTextAreaElement>>('input');

  constructor() {
    // Keep the newest message in view.
    afterRenderEffect(() => {
      this.chat.messages();
      this.chat.remoteTyping();
      const el = this.list().nativeElement;
      el.scrollTop = el.scrollHeight;
    });
  }

  focusInput(): void {
    this.input().nativeElement.focus();
  }

  /** Enter sends; Shift+Enter is a new line (and IME composition is left alone). */
  protected onEnter(event: Event): void {
    const key = event as KeyboardEvent;
    if (key.shiftKey || key.isComposing) return;
    event.preventDefault();
    this.send();
  }

  protected send(event?: Event): void {
    event?.preventDefault();
    if (!this.canSend()) return;
    if (this.chat.send(this.draft(), this.replyTarget())) {
      this.draft.set('');
      this.replyingToId.set(null);
    }
  }

  protected startReply(m: ChatEntry): void {
    this.replyingToId.set(m.id);
    this.focusInput();
  }

  protected cancelReply(): void {
    this.replyingToId.set(null);
  }

  /** Esc in the box drops the reply (and doesn't close anything else). */
  protected onEscape(event: Event): void {
    if (!this.replyTarget()) return;
    event.preventDefault();
    event.stopPropagation();
    this.cancelReply();
  }

  /** Whose message a quote is, from our point of view. */
  protected quoteName(q: ReplyQuote): string {
    return this.mineIds().has(q.id) ? 'You' : q.from;
  }

  /** Tap a quote: scroll to the original and highlight it for a moment. */
  protected jumpTo(id: string): void {
    const target = this.list().nativeElement.querySelector(`[data-id="${CSS.escape(id)}"]`);
    if (!target) return; // too old, or from before this call
    target.scrollIntoView({ block: 'center', behavior: 'smooth' });
    clearTimeout(this.flashTimer);
    this.flashId.set(id);
    this.flashTimer = setTimeout(() => this.flashId.set(null), FLASH_MS);
  }

  // Swipe right to reply (touch and pen; a mouse uses the reply button).
  protected onPointerDown(event: PointerEvent, m: ChatEntry): void {
    if (event.pointerType === 'mouse') return;
    this.swipeStart = { id: m.id, x: event.clientX, y: event.clientY, pointerId: event.pointerId };
  }

  protected onPointerMove(event: PointerEvent): void {
    const start = this.swipeStart;
    if (!start || event.pointerId !== start.pointerId) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (!this.swipe() && Math.abs(dy) > Math.abs(dx)) {
      this.swipeStart = null; // a scroll, not a swipe
      return;
    }
    if (dx > 0) this.swipe.set({ id: start.id, dx: Math.min(dx, SWIPE_MAX_PX) });
  }

  protected onPointerUp(m: ChatEntry): void {
    const swiped = (this.swipe()?.dx ?? 0) >= SWIPE_REPLY_PX;
    this.endSwipe();
    if (swiped) this.startReply(m);
  }

  protected endSwipe(): void {
    this.swipeStart = null;
    this.swipe.set(null);
  }

  protected onInput(value: string): void {
    this.draft.set(value);
    this.chat.notifyTyping(value);
  }
}
