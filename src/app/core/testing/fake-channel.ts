/**
 * Test double: just enough of an RTCDataChannel (events, readyState, send)
 * to drive the services that use the data channel.
 */
export class FakeChannel extends EventTarget {
  readyState: RTCDataChannelState = 'connecting';
  readonly send = vi.fn();

  open(): void {
    this.readyState = 'open';
    this.dispatchEvent(new Event('open'));
  }
  close(): void {
    this.readyState = 'closed';
    this.dispatchEvent(new Event('close'));
  }
  receive(data: unknown): void {
    this.dispatchEvent(new MessageEvent('message', { data }));
  }
  /** Parsed messages sent so far. */
  sent(): unknown[] {
    return this.send.mock.calls.map(([raw]) => JSON.parse(raw as string));
  }
}
