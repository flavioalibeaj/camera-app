/**
 * Room IDs: short, human-friendly codes like `abc-defg-hij`.
 * They are generated in the browser; the server only checks the format.
 */

/** Same rule as the signaling server (`server/src/events.ts`). Keep them in sync. */
export const ROOM_ID_PATTERN = /^[a-z0-9-]{3,32}$/;

const LETTERS = 'abcdefghijklmnopqrstuvwxyz';

/**
 * Returns a random `xxx-xxxx-xxx` code. 26^10 ≈ 1.4 × 10^14 combinations, so two
 * people picking the same room by accident is practically impossible.
 * `crypto.getRandomValues` (not `Math.random`) makes codes hard to guess.
 */
export function generateRoomId(): string {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  // Modulo 26 is very slightly biased (256 isn't a multiple of 26); that's fine for room names.
  const chars = Array.from(bytes, (b) => LETTERS[b % LETTERS.length]);
  return `${chars.slice(0, 3).join('')}-${chars.slice(3, 7).join('')}-${chars.slice(7).join('')}`;
}

/**
 * Turns what the user typed or pasted into a room ID, or `null` if it isn't one.
 * Accepts a bare code (`ABC-defg-hij `) or a full link (`https://host/room/abc-defg-hij?x=1`).
 */
export function parseRoomCode(input: string | null | undefined): string | null {
  let value = (input ?? '').trim();
  const fromLink = value.match(/\/room\/([^/?#\s]+)/i);
  if (fromLink) value = fromLink[1];
  value = value.toLowerCase();
  return ROOM_ID_PATTERN.test(value) ? value : null;
}
