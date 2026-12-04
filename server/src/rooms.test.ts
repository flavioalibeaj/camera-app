import { beforeEach, describe, expect, it } from 'vitest';
import { MAX_ROOM_SIZE, RoomRegistry } from './rooms.js';

describe('RoomRegistry', () => {
  let rooms: RoomRegistry;

  beforeEach(() => {
    rooms = new RoomRegistry();
  });

  it('allows 2 people per room', () => {
    expect(MAX_ROOM_SIZE).toBe(2);
  });

  it('join adds a member; the first one is the initiator', () => {
    const result = rooms.join('abc-123', 'socket-a', 'Alice');

    expect(result).toEqual({ ok: true, isInitiator: true, peers: [] });
    expect(rooms.members('abc-123')).toEqual([{ id: 'socket-a', name: 'Alice' }]);
    expect(rooms.has('abc-123')).toBe(true);
  });

  it('the second member is not the initiator and sees the first as a peer', () => {
    rooms.join('abc-123', 'socket-a', 'Alice');
    const result = rooms.join('abc-123', 'socket-b', 'Bob');

    expect(result).toEqual({ ok: true, isInitiator: false, peers: [{ id: 'socket-a', name: 'Alice' }] });
    expect(rooms.isFull('abc-123')).toBe(true);
  });

  it('rejects a third join', () => {
    rooms.join('abc-123', 'socket-a', 'Alice');
    rooms.join('abc-123', 'socket-b', 'Bob');

    expect(rooms.join('abc-123', 'socket-c', 'Carol')).toEqual({ ok: false, reason: 'full' });
    expect(rooms.members('abc-123').map((m) => m.id)).toEqual(['socket-a', 'socket-b']);
  });

  it('leave removes a member and returns who is left', () => {
    rooms.join('abc-123', 'socket-a', 'Alice');
    rooms.join('abc-123', 'socket-b', 'Bob');

    expect(rooms.leave('abc-123', 'socket-a')).toEqual([{ id: 'socket-b', name: 'Bob' }]);
    expect(rooms.isFull('abc-123')).toBe(false);
  });

  it('a room has space again after someone leaves', () => {
    rooms.join('abc-123', 'socket-a', 'Alice');
    rooms.join('abc-123', 'socket-b', 'Bob');
    rooms.leave('abc-123', 'socket-a');

    // Bob is still waiting, so Carol is the second person (not the initiator).
    expect(rooms.join('abc-123', 'socket-c', 'Carol')).toEqual({
      ok: true,
      isInitiator: false,
      peers: [{ id: 'socket-b', name: 'Bob' }],
    });
  });

  it('deletes a room once it is empty', () => {
    rooms.join('abc-123', 'socket-a', 'Alice');
    expect(rooms.size).toBe(1);

    expect(rooms.leave('abc-123', 'socket-a')).toEqual([]);
    expect(rooms.has('abc-123')).toBe(false);
    expect(rooms.size).toBe(0);
  });

  it('joining twice with the same id does not count twice', () => {
    rooms.join('abc-123', 'socket-a', 'Alice');
    const again = rooms.join('abc-123', 'socket-a', 'Alice');

    expect(again).toEqual({ ok: true, isInitiator: true, peers: [] });
    expect(rooms.members('abc-123')).toHaveLength(1);
  });

  it('leaving an unknown room or member is a no-op', () => {
    expect(rooms.leave('nope', 'socket-a')).toEqual([]);

    rooms.join('abc-123', 'socket-a', 'Alice');
    expect(rooms.leave('abc-123', 'stranger')).toEqual([{ id: 'socket-a', name: 'Alice' }]);
  });

  it('keeps rooms independent', () => {
    rooms.join('room-one', 'socket-a', 'Alice');
    rooms.join('room-two', 'socket-b', 'Bob');

    expect(rooms.members('room-one')).toHaveLength(1);
    expect(rooms.members('room-two')).toHaveLength(1);
    expect(rooms.size).toBe(2);
  });
});
