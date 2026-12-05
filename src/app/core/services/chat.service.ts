import { effect, inject, Injectable, signal, untracked } from '@angular/core';
import type { ChatMessage, DataMessage, RemoteMediaState } from '../models/data-message';
import { MAX_CHAT_LENGTH, parseDataMessage } from '../utils/data-message.util';
import { readStoredName } from '../utils/display-name.util';
import { rtcLog } from '../utils/rtc-log';
import { MediaService } from './media.service';
import { PeerConnectionService } from './peer-connection.service';
import { RecorderService } from './recorder.service';

/** A chat line plus who wrote it, from our point of view. */
export interface ChatEntry extends ChatMessage {
  mine: boolean;
}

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

  readonly messages = signal<ChatEntry[]>([]);
  /** Messages received while the panel was closed (the badge on the chat button). */
  readonly unread = signal(0);
  readonly panelOpen = signal(false);
  /** Messages can only be sent once the channel is `open`. */
  readonly channelOpen = signal(false);
  /** The other person's mic/camera/screen/recording, as they last told us (null = unknown). */
  readonly remoteState = signal<RemoteMediaState | null>(null);

  private channel: RTCDataChannel | null = null;
  private detach: (() => void) | null = null;

  constructor() {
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

  /** Sends a chat message. Resolves `false` if it couldn't be sent. */
  send(text: string): boolean {
    const trimmed = text.trim();
    if (!trimmed || trimmed.length > MAX_CHAT_LENGTH || !this.channelOpen()) return false;

    const message: ChatMessage = {
      type: 'chat',
      id: crypto.randomUUID(),
      from: readStoredName() || 'Me',
      text: trimmed,
      sentAt: Date.now(),
    };
    if (!this.post(message)) return false;
    this.messages.update((list) => [...list, { ...message, mine: true }]);
    return true;
  }

  openPanel(): void {
    this.panelOpen.set(true);
    this.unread.set(0);
  }

  closePanel(): void {
    this.panelOpen.set(false);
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
  }

  private attach(channel: RTCDataChannel | null): void {
    if (channel === this.channel) return;
    this.detach?.();
    this.detach = null;
    this.channel = channel;
    this.channelOpen.set(false);
    this.remoteState.set(null);

    if (!channel) {
      this.panelOpen.set(false); // call over: nobody to chat with
      return;
    }
    // A new channel = a new call (maybe with someone else): start a clean chat.
    this.messages.set([]);
    this.unread.set(0);

    const onOpen = () => {
      rtcLog('💬', '[chat] data channel open');
      this.channelOpen.set(true);
    };
    const onClose = () => this.channelOpen.set(false);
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
    if (this.messages().some((m) => m.id === message.id)) return; // duplicate
    this.messages.update((list) => [...list, { ...message, mine: false }]);
    if (!this.panelOpen()) this.unread.update((n) => n + 1);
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
