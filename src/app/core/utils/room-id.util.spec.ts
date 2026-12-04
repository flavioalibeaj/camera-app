import { generateRoomId, parseRoomCode, ROOM_ID_PATTERN } from './room-id.util';

describe('generateRoomId', () => {
  it('returns an xxx-xxxx-xxx code the server accepts', () => {
    for (let i = 0; i < 50; i++) {
      const id = generateRoomId();
      expect(id).toMatch(/^[a-z]{3}-[a-z]{4}-[a-z]{3}$/);
      expect(ROOM_ID_PATTERN.test(id)).toBe(true);
    }
  });

  it('is random', () => {
    const ids = new Set(Array.from({ length: 100 }, generateRoomId));
    expect(ids.size).toBe(100);
  });
});

describe('parseRoomCode', () => {
  it.each([
    ['abc-defg-hij', 'abc-defg-hij'],
    ['  ABC-Defg-HIJ  ', 'abc-defg-hij'],
    ['http://localhost:4200/room/abc-defg-hij', 'abc-defg-hij'],
    ['https://192.168.1.20:4200/room/abc-defg-hij/', 'abc-defg-hij'],
    ['https://host/room/abc-defg-hij?ref=chat#x', 'abc-defg-hij'],
  ])('reads %j as %s', (input, expected) => {
    expect(parseRoomCode(input)).toBe(expected);
  });

  it.each(['', '   ', 'ab', 'abc defg', 'abc_defg', 'https://host/gallery', null, undefined])(
    'rejects %j',
    (input) => {
      expect(parseRoomCode(input)).toBeNull();
    },
  );
});
