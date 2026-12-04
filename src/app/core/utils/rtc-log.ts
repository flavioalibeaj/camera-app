import { isDevMode } from '@angular/core';

/**
 * Teaching logger: prints every signaling / WebRTC step with an emoji so you
 * can follow a call in DevTools → Console. Silent in production builds.
 *
 *   🚪 join          👋 peer joined / left     📤 send offer/answer   📥 receive
 *   🧊 ICE candidate ⏳ candidate queued       🎥 remote track         🛑 close
 *   🔗 connectionState   ❄️ iceConnectionState   🧭 signalingState     🔁 reconnect
 */
export function rtcLog(emoji: string, step: string, data?: unknown): void {
  if (!isDevMode()) return;
  if (data === undefined) console.log(`${emoji} ${step}`);
  else console.log(`${emoji} ${step}`, data);
}
