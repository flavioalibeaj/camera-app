import type { AppEnvironment } from './app-environment';

/**
 * Template for a local TURN server. To use it:
 *   1. copy this file to `environment.turn.ts` (git-ignored: never commit it);
 *   2. fill in your server (README → "STUN, TURN and the debug panel" shows a
 *      coturn container that matches these values);
 *   3. run `npm run dev:turn` (or `npm run dev:https:turn` for your phone).
 * The `turn` build configuration then swaps `environment.ts` for your file.
 */
export const environment: AppEnvironment = {
  turn: {
    urls: 'turn:192.168.1.42:3478', // your PC's LAN IP
    username: 'demo',
    credential: 'change-me',
  },
};
