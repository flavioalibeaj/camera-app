/**
 * What travels over the `chat` RTCDataChannel, browser to browser.
 * The signaling server never sees any of it.
 *
 * Every message is one JSON object with a `type`, so chat and state can share
 * the one channel and the receiver knows which is which.
 */

/** A chat line. */
export interface ChatMessage {
  type: 'chat';
  id: string; // uuid, unique per message
  from: string; // the sender's display name
  text: string; // 1–1000 characters
  sentAt: number; // Date.now() on the sender's clock
  /** Set when this message answers an earlier one (either person's). */
  replyTo?: ReplyQuote;
}

/**
 * A copy of the message being answered: id (to jump to it), who wrote it and
 * the start of its text. A copy rather than just the id, so the quote shows
 * even if the receiver can't find the original.
 */
export interface ReplyQuote {
  id: string;
  from: string;
  text: string; // at most MAX_QUOTE_LENGTH characters
}

/**
 * "This is what I'm sending right now." The FULL state every time (not
 * "mic toggled"), so a lost or late message can never leave the other side
 * believing the wrong thing for the rest of the call.
 */
export interface MediaStateMessage {
  type: 'state';
  mic: boolean;
  cam: boolean;
  screen: boolean;
  /**
   * "I am recording this call." Shown to the other person: being recorded is
   * something you should always know about (consent and courtesy).
   */
  recording: boolean;
}

/**
 * "I am (still) typing" / "I stopped". While typing, the sender repeats
 * `typing: true` every few seconds; the receiver drops the hint if those stop
 * coming, so a lost "stopped" (or a crashed tab) can't leave it stuck on.
 */
export interface TypingMessage {
  type: 'typing';
  typing: boolean;
}

/**
 * "These chat messages of yours reached me" (`delivered`) or "I have seen
 * them" (`read`, which implies delivered). `ids` are ChatMessage ids.
 */
export interface ReceiptMessage {
  type: 'receipt';
  status: ReceiptStatus;
  ids: string[];
}

export type ReceiptStatus = 'delivered' | 'read';

export type DataMessage = ChatMessage | MediaStateMessage | TypingMessage | ReceiptMessage;

/** The other person's media, as they last told us. */
export type RemoteMediaState = Omit<MediaStateMessage, 'type'>;
