import type { AppEnvironment } from './app-environment';

/**
 * The committed environment: NO TURN server, and it must stay that way.
 * TURN credentials are secrets: put yours in `environment.turn.ts`
 * (git-ignored, see `environment.turn.example.ts`) and run `npm run dev:turn`.
 */
export const environment: AppEnvironment = {
  // Same origin (dev proxy). For a deploy: 'https://<your-signaling-host>'.
  signalingUrl: undefined,
  turn: undefined,
};
