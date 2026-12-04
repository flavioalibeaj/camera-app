/** A TURN server (spec §9). See README → "STUN, TURN and the debug panel". */
export interface TurnConfig {
  /** e.g. 'turn:192.168.1.42:3478' (add '?transport=tcp' for TCP only). */
  urls: string;
  username: string;
  credential: string;
}

export interface AppEnvironment {
  /** Optional: without it, calls use STUN only (direct paths). */
  turn?: TurnConfig;
}
