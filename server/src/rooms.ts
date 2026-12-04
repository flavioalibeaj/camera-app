/**
 * Pure room bookkeeping: no sockets, no network. Just "who is in which room".
 *
 * Keeping this separate from Socket.IO makes the rules (max 2 people, delete
 * empty rooms) trivial to unit test. `signaling.ts` asks this registry for
 * permission, and only then touches sockets.
 *
 * Note: Socket.IO also has a built-in "rooms" feature (`socket.join(id)`), but
 * that is only a broadcasting helper. It has no size limit. This registry is
 * what enforces the 1-to-1 rule.
 */

/** 1-to-1 calls only. A third person gets "room full". */
export const MAX_ROOM_SIZE = 2;

export interface Member {
  id: string; // the socket id
  name: string;
}

export type JoinResult =
  | {
      ok: true;
      /** true when you are the first person in the room. */
      isInitiator: boolean;
      /** Everyone who was already in the room before you. */
      peers: Member[];
    }
  | { ok: false; reason: 'full' };

export class RoomRegistry {
  /** roomId → (memberId → name). A Map keeps insertion order: first joiner first. */
  private readonly rooms = new Map<string, Map<string, string>>();

  join(roomId: string, memberId: string, name: string): JoinResult {
    const room = this.rooms.get(roomId) ?? new Map<string, string>();

    // Joining a room you are already in is harmless (e.g. a double click):
    // don't count the same person twice.
    const alreadyIn = room.has(memberId);
    if (!alreadyIn && room.size >= MAX_ROOM_SIZE) {
      return { ok: false, reason: 'full' };
    }

    const peers = [...room].filter(([id]) => id !== memberId).map(([id, n]) => ({ id, name: n }));
    room.set(memberId, name);
    this.rooms.set(roomId, room);

    return { ok: true, isInitiator: peers.length === 0, peers };
  }

  /** Removes a member. Returns who is still in the room. Empty rooms are deleted. */
  leave(roomId: string, memberId: string): Member[] {
    const room = this.rooms.get(roomId);
    if (!room) return [];
    room.delete(memberId);
    if (room.size === 0) {
      this.rooms.delete(roomId);
      return [];
    }
    return this.members(roomId);
  }

  members(roomId: string): Member[] {
    const room = this.rooms.get(roomId);
    return room ? [...room].map(([id, name]) => ({ id, name })) : [];
  }

  isFull(roomId: string): boolean {
    return (this.rooms.get(roomId)?.size ?? 0) >= MAX_ROOM_SIZE;
  }

  has(roomId: string): boolean {
    return this.rooms.has(roomId);
  }

  /** Number of rooms that currently exist. */
  get size(): number {
    return this.rooms.size;
  }
}
