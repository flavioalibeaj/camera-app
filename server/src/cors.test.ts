/// <reference types="vitest/globals" />
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { parseCorsOrigins } from './cors.js';
import { createSignalingServer } from './signaling.js';

describe('parseCorsOrigins', () => {
  it('is empty when unset or blank', () => {
    expect(parseCorsOrigins(undefined)).toEqual([]);
    expect(parseCorsOrigins('  ')).toEqual([]);
  });

  it('splits a comma-separated list and trims it', () => {
    expect(parseCorsOrigins('https://a.example, https://b.example,,')).toEqual(['https://a.example', 'https://b.example']);
  });
});

describe('CORS on the signaling server', () => {
  /** The `access-control-allow-origin` a browser at `origin` would get. */
  async function allowedOrigin(corsOrigin: string[] | undefined, origin: string): Promise<string | null> {
    const httpServer = createServer();
    const io = createSignalingServer(httpServer, { log: () => {}, corsOrigin });
    await new Promise<void>((resolve) => httpServer.listen(0, resolve));
    try {
      const { port } = httpServer.address() as AddressInfo;
      const res = await fetch(`http://localhost:${port}/socket.io/?EIO=4&transport=polling`, { headers: { Origin: origin } });
      await res.text();
      return res.headers.get('access-control-allow-origin');
    } finally {
      await io.close();
    }
  }

  it('allows a configured origin', async () => {
    expect(await allowedOrigin(['https://chat.example.com'], 'https://chat.example.com')).toBe('https://chat.example.com');
  });

  it('does not allow other origins', async () => {
    expect(await allowedOrigin(['https://chat.example.com'], 'https://evil.example.com')).toBeNull();
  });

  it('sends no CORS header at all by default (same-origin, dev proxy)', async () => {
    expect(await allowedOrigin(undefined, 'https://chat.example.com')).toBeNull();
  });
});
