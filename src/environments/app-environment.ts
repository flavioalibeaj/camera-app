/** A TURN server (spec §9). See README → "STUN, TURN and the debug panel". */
export interface TurnConfig {
  /** e.g. 'turn:192.168.1.42:3478' (add '?transport=tcp' for TCP only). */
  urls: string;
  username: string;
  credential: string;
}

export interface AppEnvironment {
  /**
   * Where the signaling server is, e.g. 'https://signal.example.com'.
   * Unset = the page's own origin: `ng serve` proxies /socket.io to the local
   * server (proxy.conf.json). Set it when the server is hosted elsewhere, and
   * add this site's origin to the server's CORS_ORIGIN.
   */
  signalingUrl?: string;
  /** Optional: without it, calls use STUN only (direct paths). */
  turn?: TurnConfig;
}
