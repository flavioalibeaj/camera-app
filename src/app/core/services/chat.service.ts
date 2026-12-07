import { DOCUMENT } from '@angular/common';
import { DestroyRef, effect, inject, Injectable, signal, untracked } from '@angular/core';
import type { ChatMessage, DataMessage, ReceiptStatus, RemoteMediaState } from '../models/data-message';
import { MAX_CHAT_LENGTH, MAX_QUOTE_LENGTH, MAX_RECEIPT_IDS, parseDataMessage } from '../utils/data-message.util';
import { Subject } from 'rxjs';
import { readStoredName } from '../utils/display-name.util';
import { rtcLog } from '../utils/rtc-log';
import { MediaService } from './media.service';
import { PeerConnectionService } from './peer-connection.service';
import { RecorderService } from './recorder.service';

/** How far one of MY messages got: sent → delivered → read. */
export type MessageStatus = 'sent' | ReceiptStatus;

/** A chat line plus who wrote it, from our point of view. */
export interface ChatEntry extends ChatMessage {
  mine: boolean;
  /** Only on my own messages. */
  status?: MessageStatus;
}

const STATUS_RANK: Record<MessageStatus, number> = { sent: 0, delivered: 1, read: 2 };

/** No keystroke for this long = "stopped typing". */
export const TYPING_IDLE_MS = 3000;
/** While typing, say so again this often (keeps the other side's hint alive). */
export const TYPING_RESEND_MS = 2000;
/** Drop the other person's hint if they haven't confirmed it for this long. */
export const TYPING_EXPIRE_MS = 6000;

/**
 * Chat + "my mic/camera state" over the `chat` RTCDataChannel.
 *
 * An RTCDataChannel sends any data (here: small JSON strings) over the SAME
 * peer-to-peer, encrypted (DTLS) connection as the audio and video. It was
 * opened with `{ ordered: true }` and default reliability: like TCP, every
 * message arrives, in order. (Games use `ordered: false, maxRetransmits: 0`:
 * like UDP, a late position update is worthless anyway.)
 *
 * Nothing is stored anywhere: the server never sees the messages, so when
 * the call ends the conversation is gone.
 */
@Injectable({ providedIn: 'root' })
export class ChatService {
  private readonly peer = inject(PeerConnectionService);
  private readonly media = inject(MediaService);
  private readonly recorder = inject(RecorderService);
  private readonly document = inject(DOCUMENT);

  readonly messages = signal<ChatEntry[]>([]);
  /** Messages received while the panel was closed (the badge on the chat button). */
  readonly unread = signal(0);
  readonly panelOpen = signal(false);
  /** Messages can only be sent once the channel is `open`. */
  readonly channelOpen = signal(false);
  /** The other person's mic/camera/screen/recording, as they last told us (null = unknown). */
  readonly remoteState = signal<RemoteMediaState | null>(null);
  /** Each new message from the other person, as it arrives (for the pop-ups over the video). */
  readonly received$ = new Subject<ChatEntry>();
  /** The other person is typing a message right now. */
  readonly remoteTyping = signal(false);

  private channel: RTCDataChannel | null = null;
  private detach: (() => void) | null = null;

  /** Whether we last told the other side "I'm typing", and when. */
  private typing = false;
  private typingSentAt = 0;
  private typingIdleTimer: ReturnType<typeof setTimeout> | undefined;
  private remoteTypingTimer: ReturnType<typeof setTimeout> | undefined;
  /** Their messages we received but haven't told them we've read yet. */
  private unreadIds: string[] = [];

  constructor() {
    // Coming back to the tab with the chat open = reading what arrived meanwhile.
    const onVisibility = () => this.markRead();
    this.document.addEventListener('visibilitychange', onVisibility);
    inject(DestroyRef).onDestroy(() => {
      this.document.removeEventListener('visibilitychange', onVisibility);
      this.stopTimers();
    });

    // Follow whichever channel the current call has (null between calls).
    effect(() => {
      const channel = this.peer.dataChannel();
      untracked(() => this.attach(channel));
    });

    // Tell the other side our state as soon as the channel opens, and again
    // on every change (mute, camera off, screen share, recording).
    effect(() => {
      const state: RemoteMediaState = {
        mic: this.media.micEnabled() && this.media.hasAudio(),
        cam: this.media.camEnabled() && this.media.hasVideo(),
        screen: this.media.sharing(),
        recording: this.recorder.recording(),
      };
      if (this.channelOpen()) untracked(() => this.post({ type: 'state', ...state }));
    });
  }

  /** Sends a chat message, optionally as a reply to `replyTo`. `false` if it couldn't be sent. */
  send(text: string, replyTo?: ChatMessage | null): boolean {
    const trimmed = text.trim();
    if (!trimmed || trimmed.length > MAX_CHAT_LENGTH || !this.channelOpen()) return false;

    const message: ChatMessage = {
      type: 'chat',
      id: crypto.randomUUID(),
      from: readStoredName() || 'Me',
      text: trimmed,
      sentAt: Date.now(),
    };
    if (replyTo) {
      message.replyTo = { id: replyTo.id, from: replyTo.from, text: replyTo.text.slice(0, MAX_QUOTE_LENGTH) };
    }
    if (!this.post(message)) return false;
    this.messages.update((list) => [...list, { ...message, mine: true, status: 'sent' }]);
    // The message itself ends the other side's "typing…": no need to say so.
    this.clearTyping();
    return true;
  }

  /**
   * Call on every change to the draft. Sends "typing" (at most every
   * TYPING_RESEND_MS), and "stopped" once the draft is empty or after
   * TYPING_IDLE_MS without a keystroke.
   */
  notifyTyping(draft: string): void {
    if (!draft.trim()) {
      this.stopTyping();
      return;
    }
    if (!this.channelOpen()) return;
    const now = Date.now();
    if (!this.typing || now - this.typingSentAt >= TYPING_RESEND_MS) {
      if (this.post({ type: 'typing', typing: true })) {
        this.typing = true;
        this.typingSentAt = now;
      }
    }
    clearTimeout(this.typingIdleTimer);
    this.typingIdleTimer = setTimeout(() => this.stopTyping(), TYPING_IDLE_MS);
  }

  openPanel(): void {
    this.panelOpen.set(true);
    this.unread.set(0);
    this.markRead();
  }

  closePanel(): void {
    this.panelOpen.set(false);
    this.stopTyping();
  }

  togglePanel(): void {
    if (this.panelOpen()) this.closePanel();
    else this.openPanel();
  }

  /** Hang up: the conversation is gone (it only ever lived in the two browsers). */
  reset(): void {
    this.messages.set([]);
    this.unread.set(0);
    this.panelOpen.set(false);
    this.remoteState.set(null);
    this.unreadIds = [];
    this.stopTimers();
  }

  private attach(channel: RTCDataChannel | null): void {
    if (channel === this.channel) return;
    this.detach?.();
    this.detach = null;
    this.channel = channel;
    this.channelOpen.set(false);
    this.remoteState.set(null);
    this.stopTimers();

    if (!channel) {
      this.panelOpen.set(false); // call over: nobody to chat with
      return;
    }
    // A new channel = a new call (maybe with someone else): start a clean chat.
    this.messages.set([]);
    this.unread.set(0);
    this.unreadIds = [];

    const onOpen = () => {
      rtcLog('💬', '[chat] data channel open');
      this.channelOpen.set(true);
    };
    const onClose = () => {
      this.channelOpen.set(false);
      this.stopTimers();
    };
    const onMessage = (event: MessageEvent) => this.receive(event.data);
    channel.addEventListener('open', onOpen);
    channel.addEventListener('close', onClose);
    channel.addEventListener('message', onMessage);
    this.detach = () => {
      channel.removeEventListener('open', onOpen);
      channel.removeEventListener('close', onClose);
      channel.removeEventListener('message', onMessage);
    };

    // The answerer gets the channel via `ondatachannel`, and by the time we
    // look at it it may ALREADY be open: then no 'open' event will ever come.
    if (channel.readyState === 'open') onOpen();
  }

  private receive(raw: unknown): void {
    const message = parseDataMessage(raw);
    if (!message) {
      console.warn('Ignored an invalid data channel message');
      return;
    }
    if (message.type === 'state') {
      const { mic, cam, screen, recording } = message;
      rtcLog('📡', '[chat] remote state', { mic, cam, screen, recording });
      this.remoteState.set({ mic, cam, screen, recording });
      return;
    }
    if (message.type === 'typing') {
      this.setRemoteTyping(message.typing);
      return;
    }
    if (message.type === 'receipt') {
      this.applyReceipt(message.status, message.ids);
      return;
    }
    if (this.messages().some((m) => m.id === message.id)) return; // duplicate
    this.setRemoteTyping(false); // they finished typing: here's the message
    const entry: ChatEntry = { ...message, mine: false };
    this.messages.update((list) => [...list, entry]);
    if (!this.panelOpen()) this.unread.update((n) => n + 1);
    this.received$.next(entry);

    if (this.isReading()) {
      this.post({ type: 'receipt', status: 'read', ids: [message.id] });
    } else {
      this.post({ type: 'receipt', status: 'delivered', ids: [message.id] });
      this.unreadIds.push(message.id);
    }
  }

  /** The user can actually see the chat: panel open and the tab in front. */
  private isReading(): boolean {
    return this.panelOpen() && this.document.visibilityState === 'visible';
  }

  /** Tells the other side we've now read everything they sent. */
  private markRead(): void {
    if (!this.unreadIds.length || !this.isReading()) return;
    for (let i = 0; i < this.unreadIds.length; i += MAX_RECEIPT_IDS) {
      this.post({ type: 'receipt', status: 'read', ids: this.unreadIds.slice(i, i + MAX_RECEIPT_IDS) });
    }
    this.unreadIds = [];
  }

  /** Moves my messages forward (never back: a late "delivered" can't undo "read"). */
  private applyReceipt(status: ReceiptStatus, ids: string[]): void {
    const wanted = new Set(ids);
    const rank = STATUS_RANK[status];
    const list = this.messages();
    if (!list.some((m) => m.mine && wanted.has(m.id) && STATUS_RANK[m.status ?? 'sent'] < rank)) return;
    this.messages.set(
      list.map((m) => (m.mine && wanted.has(m.id) && STATUS_RANK[m.status ?? 'sent'] < rank ? { ...m, status } : m)),
    );
  }

  private setRemoteTyping(typing: boolean): void {
    clearTimeout(this.remoteTypingTimer);
    this.remoteTyping.set(typing);
    if (typing) this.remoteTypingTimer = setTimeout(() => this.remoteTyping.set(false), TYPING_EXPIRE_MS);
  }

  /** Says "stopped typing" if we had said we were. */
  private stopTyping(): void {
    const wasTyping = this.typing;
    this.clearTyping();
    if (wasTyping) this.post({ type: 'typing', typing: false });
  }

  private clearTyping(): void {
    clearTimeout(this.typingIdleTimer);
    this.typing = false;
  }

  /** Forget both sides' typing state (channel gone, call over). */
  private stopTimers(): void {
    this.clearTyping();
    clearTimeout(this.remoteTypingTimer);
    this.remoteTyping.set(false);
  }

  private post(message: DataMessage): boolean {
    const channel = this.channel;
    if (!channel || channel.readyState !== 'open') return false;
    try {
      channel.send(JSON.stringify(message));
      return true;
    } catch (err) {
      console.warn('Could not send on the data channel', err);
      return false;
    }
  }
}
