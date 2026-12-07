import { effect, inject, Injectable, signal, untracked } from '@angular/core';
import { Subject } from 'rxjs';
import type { DataMessage } from '../models/data-message';
import { parseDataMessage } from '../utils/data-message.util';
import { rtcLog } from '../utils/rtc-log';
import { PeerConnectionService } from './peer-connection.service';

/**
 * The `chat` RTCDataChannel: typed JSON messages, browser to browser.
 *
 * An RTCDataChannel sends any data (here: small JSON strings) over the SAME
 * peer-to-peer, encrypted (DTLS) connection as the audio and video. It was
 * opened with `{ ordered: true }` and default reliability: like TCP, every
 * message arrives, in order. (Games use `ordered: false, maxRetransmits: 0`:
 * like UDP, a late position update is worthless anyway.)
 *
 * This service only moves messages: it follows the current call's channel,
 * checks everything that arrives (it comes from another browser: untrusted)
 * and hands it on by `received$`. What the messages mean is up to
 * ChatService (chat, typing, receipts) and RemoteStateService (mic/camera).
 */
@Injectable({ providedIn: 'root' })
export class DataChannelService {
  private readonly peer = inject(PeerConnectionService);

  /** Messages can only be sent once the channel is `open`. */
  readonly open = signal(false);
  /** Every valid message from the other side, in order. */
  readonly received$ = new Subject<DataMessage>();
  /**
   * The call's channel changed: a new one (a new call, maybe with someone
   * else) or `null` (call over). Emitted synchronously, before any of the new
   * channel's messages, so listeners can start clean.
   */
  readonly changed$ = new Subject<RTCDataChannel | null>();

  private channel: RTCDataChannel | null = null;
  private detach: (() => void) | null = null;

  constructor() {
    // Follow whichever channel the current call has (null between calls).
    effect(() => {
      const channel = this.peer.dataChannel();
      untracked(() => this.attach(channel));
    });
  }

  /** Sends one message. `false` if the channel isn't open (or sending failed). */
  post(message: DataMessage): boolean {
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

  private attach(channel: RTCDataChannel | null): void {
    if (channel === this.channel) return;
    this.detach?.();
    this.detach = null;
    this.channel = channel;
    this.open.set(false);
    this.changed$.next(channel);
    if (!channel) return;

    const onOpen = () => {
      rtcLog('💬', '[data] channel open');
      this.open.set(true);
    };
    const onClose = () => this.open.set(false);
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
    this.received$.next(message);
  }
}
