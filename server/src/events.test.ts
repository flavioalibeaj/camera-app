import { describe, expect, it } from 'vitest';
import { isSignalPayload, isValidJoin, isValidName, isValidRoomId } from './events.js';

describe('isValidRoomId', () => {
  it.each(['abc', 'abc-defg-hij', 'room-42', 'a'.repeat(32)])('accepts %s', (id) => {
    expect(isValidRoomId(id)).toBe(true);
  });

  it.each([
    ['too short', 'ab'],
    ['too long', 'a'.repeat(33)],
    ['uppercase', 'ABC-123'],
    ['spaces', 'abc 123'],
    ['other symbols', 'abc_123'],
    ['not a string', 123],
    ['missing', undefined],
  ])('rejects %s', (_label, id) => {
    expect(isValidRoomId(id)).toBe(false);
  });
});

describe('isValidName', () => {
  it('accepts 1 to 30 characters', () => {
    expect(isValidName('A')).toBe(true);
    expect(isValidName('x'.repeat(30))).toBe(true);
  });

  it('rejects empty, whitespace-only, too long and non-strings', () => {
    expect(isValidName('')).toBe(false);
    expect(isValidName('   ')).toBe(false);
    expect(isValidName('x'.repeat(31))).toBe(false);
    expect(isValidName(42)).toBe(false);
    expect(isValidName(null)).toBe(false);
  });
});

describe('isValidJoin', () => {
  it('needs both a valid roomId and a valid name', () => {
    expect(isValidJoin({ roomId: 'abc-123', name: 'Alice' })).toBe(true);
    expect(isValidJoin({ roomId: 'ABC', name: 'Alice' })).toBe(false);
    expect(isValidJoin({ roomId: 'abc-123', name: '' })).toBe(false);
    expect(isValidJoin({ roomId: 'abc-123' })).toBe(false);
    expect(isValidJoin('abc-123')).toBe(false);
    expect(isValidJoin(null)).toBe(false);
  });
});

describe('isSignalPayload', () => {
  it('accepts a description or a candidate', () => {
    expect(isSignalPayload({ description: { type: 'offer', sdp: 'v=0…' } })).toBe(true);
    expect(isSignalPayload({ candidate: { candidate: 'candidate:1 1 udp …', sdpMid: '0' } })).toBe(true);
  });

  it('rejects anything else', () => {
    expect(isSignalPayload({})).toBe(false);
    expect(isSignalPayload({ description: 'offer' })).toBe(false);
    expect(isSignalPayload({ candidate: null })).toBe(false);
    expect(isSignalPayload(null)).toBe(false);
    expect(isSignalPayload('hello')).toBe(false);
    expect(isSignalPayload([])).toBe(false);
  });
});
