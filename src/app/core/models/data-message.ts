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

export type DataMessage = ChatMessage | MediaStateMessage;

/** The other person's media, as they last told us. */
export type RemoteMediaState = Omit<MediaStateMessage, 'type'>;
