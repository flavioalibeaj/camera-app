import { MAX_CHAT_LENGTH, MAX_QUOTE_LENGTH, MAX_RECEIPT_IDS, parseDataMessage } from './data-message.util';

const chat = { type: 'chat', id: 'm1', from: 'Bob', text: 'Hi!', sentAt: 1_700_000_000_000 };
const state = { type: 'state', mic: false, cam: true, screen: false, recording: true };
const typing = { type: 'typing', typing: true };
const receipt = { type: 'receipt', status: 'read', ids: ['m1', 'm2'] };
const json = (v: unknown) => JSON.stringify(v);

describe('parseDataMessage', () => {
  it('accepts a chat message', () => {
    expect(parseDataMessage(json(chat))).toEqual(chat);
  });

  it('accepts a state message', () => {
    expect(parseDataMessage(json(state))).toEqual(state);
  });

  it('accepts a reply, and a broken quote only loses the quote', () => {
    const replyTo = { id: 'm0', from: 'Alice', text: 'Earlier' };
    expect(parseDataMessage(json({ ...chat, replyTo }))).toEqual({ ...chat, replyTo });
    expect(parseDataMessage(json({ ...chat, replyTo: { ...replyTo, text: 'x'.repeat(MAX_QUOTE_LENGTH + 1) } }))).toEqual(chat);
    expect(parseDataMessage(json({ ...chat, replyTo: 'm0' }))).toEqual(chat);
  });

  it('accepts typing and receipt messages', () => {
    expect(parseDataMessage(json(typing))).toEqual(typing);
    expect(parseDataMessage(json({ ...receipt, status: 'delivered' }))).toEqual({ ...receipt, status: 'delivered' });
    expect(parseDataMessage(json(receipt))).toEqual(receipt);
  });

  it('reads a missing "recording" (an older app) as not recording', () => {
    const { recording: _, ...old } = state;
    expect(parseDataMessage(json(old))).toEqual({ ...old, recording: false });
  });

  it('keeps only the known fields', () => {
    expect(parseDataMessage(json({ ...chat, html: '<img onerror=alert(1)>' }))).toEqual(chat);
  });

  it.each([
    ['a non-string (binary frame)', new ArrayBuffer(4)],
    ['broken JSON', '{"type":'],
    ['a JSON array', '[1,2]'],
    ['null', 'null'],
    ['an unknown type', json({ type: 'hello' })],
    ['a chat without text', json({ ...chat, text: undefined })],
    ['empty text', json({ ...chat, text: '' })],
    ['text over the limit', json({ ...chat, text: 'x'.repeat(MAX_CHAT_LENGTH + 1) })],
    ['a too-long name', json({ ...chat, from: 'x'.repeat(31) })],
    ['a non-number time', json({ ...chat, sentAt: 'now' })],
    ['a string instead of a boolean', json({ ...state, mic: 'false' })],
    ['a state with a missing flag', json({ type: 'state', mic: true, cam: true })],
    ['a non-boolean recording flag', json({ ...state, recording: 'yes' })],
    ['a non-boolean typing flag', json({ ...typing, typing: 1 })],
    ['an unknown receipt status', json({ ...receipt, status: 'seen' })],
    ['a receipt without ids', json({ ...receipt, ids: [] })],
    ['a receipt with a non-string id', json({ ...receipt, ids: ['m1', 2] })],
    ['a receipt with too many ids', json({ ...receipt, ids: Array.from({ length: MAX_RECEIPT_IDS + 1 }, (_, i) => `m${i}`) })],
  ])('rejects %s', (_, raw) => {
    expect(parseDataMessage(raw)).toBeNull();
  });

  it('accepts text of exactly the limit', () => {
    expect(parseDataMessage(json({ ...chat, text: 'x'.repeat(MAX_CHAT_LENGTH) }))).not.toBeNull();
  });
});
