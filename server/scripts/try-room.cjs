// Manual test: three fake "browsers" join the same room on a running server.
// Usage: start the server (`npm --prefix server run dev`), then in another
// terminal run `npm --prefix server run try-room`.
// Expected: Alice is the initiator, Bob gets Alice's name, Alice gets
// peer-joined, Carol gets room-full. Watch the server's log lines too.
const { io } = require('socket.io-client');

const url = process.env.SIGNALING_URL ?? 'http://localhost:3001';

['Alice', 'Bob', 'Carol'].forEach((name, i) => {
  const socket = io(url);
  socket.onAny((event, payload) => console.log(`${name} <- ${event} ${JSON.stringify(payload ?? {})}`));
  socket.on('connect_error', (err) => console.error(`${name}: cannot connect to ${url} (${err.message})`));
  // Join one after another so the order is predictable.
  setTimeout(() => socket.emit('join', { roomId: 'abc-123', name }), 300 * i);
});

// Exiting disconnects everyone: watch the server log the two "leave" lines.
setTimeout(() => process.exit(0), 1500);
