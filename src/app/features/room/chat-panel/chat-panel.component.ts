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
import { MAX_CHAT_LENGTH } from '../../../core/utils/data-message.util';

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
    if (this.chat.send(this.draft())) this.draft.set('');
  }

  protected onInput(value: string): void {
    this.draft.set(value);
    this.chat.notifyTyping(value);
  }
}
