import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { ChatEntry, MessageStatus } from '../../../core/services/chat.service';
import { SwipeDirection, SwipeDirective } from '../../../shared/swipe/swipe.directive';

/** Swipe a message this far right to reply to it (touch). */
export const SWIPE_REPLY_PX = 56;
/** The bubble follows the finger at most this far. */
const SWIPE_MAX_PX = 72;

/** The tick on my messages: ✓ sent, ✓✓ delivered, highlighted ✓✓ read. */
const STATUS_ICON: Record<MessageStatus, { icon: string; label: string }> = {
  sent: { icon: 'done', label: 'Sent' },
  delivered: { icon: 'done_all', label: 'Delivered' },
  read: { icon: 'done_all', label: 'Read' },
};

/**
 * One chat message: the bubble (with the quote it answers, the time and
 * ticks in its corner) and its reply button. Reply with the button (mouse,
 * keyboard) or by swiping the bubble right (touch).
 */
@Component({
  selector: 'app-chat-message',
  imports: [DatePipe, MatButtonModule, MatIconModule, MatTooltipModule, SwipeDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './chat-message.component.html',
  styleUrl: './chat-message.component.scss',
  host: {
    class: 'message',
    '[class.mine]': 'message().mine',
    '[class.first]': 'first()',
    '[class.flash]': 'flash()',
    '[class.swiping]': 'offset() > 0',
    // The panel finds a message by this when jumping to it from a quote.
    '[attr.data-id]': 'message().id',
  },
})
export class ChatMessageComponent {
  readonly message = input.required<ChatEntry>();
  /** First of a group: shows the sender's name above it. */
  readonly first = input(true);
  /** Last of a group: shows the time. */
  readonly last = input(true);
  /** Briefly highlighted (jumped to from a quote). */
  readonly flash = input(false);
  /** Who wrote the quoted message, from our point of view ("You" or a name). */
  readonly quoteFrom = input('');

  readonly reply = output<void>();
  /** The quote was tapped: show the message it quotes (by id). */
  readonly showQuoted = output<string>();

  protected readonly statusIcon = STATUS_ICON;
  protected readonly swipeReplyPx = SWIPE_REPLY_PX;
  /** How far the bubble is being swiped right. */
  protected readonly offset = signal(0);

  protected onSwipeMove(dx: number): void {
    this.offset.set(Math.min(Math.max(dx, 0), SWIPE_MAX_PX)); // right only
  }

  protected onSwiped(direction: SwipeDirection): void {
    if (direction === 'right') this.reply.emit();
  }
}
