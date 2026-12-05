/**
 * CORS for a deployed signaling server.
 *
 * In development there is nothing to configure: `ng serve` proxies
 * /socket.io to this server, so the browser only ever talks to its own origin.
 * Deployed, the web app (say https://chat.example.com) and this server
 * (https://signal.example.com) are different origins, and the browser only
 * lets the app connect if the server says that origin is allowed.
 *
 * CORS_ORIGIN="https://chat.example.com,https://www.chat.example.com"
 */

/** `"a, b,,c"` → `['a', 'b', 'c']`. Empty/missing → `[]` (no CORS: same-origin only). */
export function parseCorsOrigins(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
}
