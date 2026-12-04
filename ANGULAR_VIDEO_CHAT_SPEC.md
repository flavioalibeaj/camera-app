# 1-to-1 Video Chat (Angular + WebRTC) — Build Spec for AI Assistant

> **Instructions to the AI:**
> - I am building this **to learn WebRTC**. Build it **milestone by milestone** (section 11). **Stop after each milestone**, tell me how to test it, explain in plain words what the new code does and why, and wait for my "continue".
> - Use **raw WebRTC APIs** (`RTCPeerConnection`, `getUserMedia`, `RTCDataChannel`). **Do not use** PeerJS, simple-peer, LiveKit, Twilio, Agora, Daily, or any other WebRTC wrapper or SDK.
> - Add short teaching comments at every important WebRTC step, such as `// 1. Caller creates an offer: describes what media it wants to send`.
> - When something is not covered here, choose the simplest option and note it in the README under "Decisions".
> - **Use plan mode for every milestone, and make the git commits yourself.** Follow the workflow in section 0 exactly.

---

## 0. Workflow: Plan Mode + Automatic Commits (follow for EVERY milestone)

### 0.1 Plan first (plan mode)
1. At the start of each milestone, **enter plan mode yourself**, using the `EnterPlanMode` tool. Do not create or edit files while planning.
2. In plan mode, read the relevant spec sections and the current code. Then write a plan with:
   - the goal of the milestone, in one sentence
   - the files you will create or change
   - the WebRTC/Angular concepts I will learn in this milestone
   - how you will verify it (the tests and commands to run)
   - how I can test it by hand
   - the commit(s) you will make
3. Present the plan with `ExitPlanMode` and **wait for my approval**. If I ask for changes, revise the plan and present it again.
4. Only after approval, implement the milestone.

### 0.2 Build, verify, commit (do this yourself, no need to ask)
1. Implement the approved plan.
2. Verify before committing:
   - Server: `npm --prefix server test`, plus `npm --prefix server run build` once the server exists.
   - Client: `npm --prefix client test -- --watch=false`, plus `npm --prefix client run build` once the client exists.
   - If anything fails, fix it before committing. **Never commit failing tests or a broken build.** If you cannot fix it, stop and explain the problem to me instead of committing.
3. **Commit by yourself** when the checks pass. I give permission in advance for `git add` and `git commit` in this repo, so do not ask each time:
   - Use **small, logical commits**: one per meaningful step, not one giant commit per milestone. For example, server room logic, then server tests, then the Socket.IO wiring.
   - Use **Conventional Commits** messages, with the milestone number in the scope:
     - `feat(m1): add room join/leave logic to signaling server`
     - `test(m1): cover room-full and peer-left events`
     - `fix(m3): queue ICE candidates until remote description is set`
     - `docs(m10): explain STUN/TURN in README`
   - Add a short body explaining **why** when it's not obvious. These messages are part of my learning.
   - Stage files explicitly (`git add <paths>`). Never use `git add -A` blindly. Check `git status` before each commit.
   - **Never commit** `node_modules/`, `dist/`, `.angular/`, `.env`, TURN credentials, certificates, or any secrets.
4. **Do not** `git push`, create remote repos, rewrite history (`rebase`, `--amend` on pushed commits, `reset --hard`), or skip hooks (`--no-verify`) unless I explicitly ask.
5. After the last commit of the milestone, create a git tag `milestone-N` (for example `milestone-3`). I can then jump back with `git checkout milestone-3` to compare.

### 0.3 Stop and report
At the end of each milestone, stop and give me:
- what was built, and a plain-words explanation of the new concepts
- the list of commits made (`git log --oneline milestone-<N-1>..HEAD`)
- how to test it manually
- one short exercise to try myself

Then wait for me to say **"continue"** before entering plan mode for the next milestone.

---

## 1. Goal

A two-person video call app:

1. User A creates a room and gets a shareable link like `https://host/room/abc-123`.
2. User B opens the link. Both see and hear each other.
3. During the call they can:
   - mute/unmute
   - turn the camera on/off
   - flip the camera
   - share their screen
   - send text messages
   - take a snapshot
   - record the call
   - hang up
4. Snapshots and recordings are saved **locally** (IndexedDB) and shown in a gallery.

A room holds **at most 2 people**. A third person sees "Room is full".

---

## 2. How It Works (put this explanation in the README)

```
 Browser A (caller)            Signaling server             Browser B (callee)
 ──────────────────            ────────────────             ──────────────────
 join room ───────────────────►  room: [A]
                                 room: [A, B]  ◄──────────── join room
 ◄──────── "peer-joined" ──────
 createOffer()
 setLocalDescription(offer)
 offer ───────────────────────► relay ─────────────────────► setRemoteDescription(offer)
                                                             createAnswer()
                                                             setLocalDescription(answer)
 setRemoteDescription(answer) ◄ relay ◄───────────────────── answer
 ICE candidates  ◄────────────► relay ◄────────────────────► ICE candidates
 ══════════════ direct peer-to-peer audio/video/data (via STUN, or TURN relay) ══════════════
```

- **Signaling server:** only passes small JSON messages between the two browsers. Video **never** goes through it.
- **STUN:** tells each browser its public address. Use the free `stun:stun.l.google.com:19302`.
- **TURN:** relays media when a direct connection is impossible (strict networks). Optional for learning. See section 9.

---

## 3. Tech Stack

| Part      | Choice                                                                       |
| --------- | ---------------------------------------------------------------------------- |
| Client    | Angular (latest stable), standalone components, signals, TypeScript strict   |
| UI        | Angular Material (Material 3), Material Symbols icons                        |
| Signaling | Node.js + TypeScript + **Socket.IO** (`socket.io` server, `socket.io-client` in Angular) |
| Media     | Native WebRTC browser APIs                                                   |
| Storage   | IndexedDB via `idb` (snapshots and recordings)                               |
| Testing   | Client: Angular default runner. Server: Vitest + `socket.io-client`          |
| Dev tools | `concurrently` to run client and server together                             |

---

## 4. Setup Commands

Create a repo with two projects:

```bash
mkdir video-chat && cd video-chat
git init -b main
npm init -y
npm install -D concurrently

# Signaling server
mkdir server && cd server
npm init -y
npm install socket.io
npm install -D typescript tsx @types/node vitest socket.io-client
npx tsc --init
cd ..

# Angular client
npx @angular/cli@latest new client --routing --style=scss --ssr=false
cd client
npx ng add @angular/material
npm install socket.io-client idb
npm install -D fake-indexeddb
cd ..
```

Root `package.json` scripts:

```json
{
  "dev": "concurrently -n server,client \"npm --prefix server run dev\" \"npm --prefix client start\"",
  "dev:https": "concurrently -n server,client \"npm --prefix server run dev\" \"npm --prefix client run start:https\""
}
```

- Server scripts:
  - `"dev": "tsx watch src/index.ts"`
  - `"test": "vitest run"`
  - `"build": "tsc"`
- Client scripts:
  - `"start": "ng serve --proxy-config proxy.conf.json"`
  - `"start:https": "ng serve --ssl --host 0.0.0.0 --proxy-config proxy.conf.json"`

**Git setup:**
- `ng new` creates its own `.git` inside `client/`. **Delete `client/.git`** so there is only one repo at the root.
- Create a root `.gitignore` containing `node_modules/`, `dist/`, `.angular/`, `coverage/`, `.env*`, `*.pem`, `*.key`, `.DS_Store`.
- First commit: `chore(m0): scaffold server and Angular client`, then tag it `milestone-0`.

`client/proxy.conf.json` routes Socket.IO through the Angular dev server. The client then uses the **same origin**, which avoids mixed-content and CORS problems over HTTPS:

```json
{
  "/socket.io": { "target": "http://localhost:3001", "ws": true, "changeOrigin": true }
}
```

---

## 5. Project Structure

```
video-chat/
├── package.json
├── README.md
├── server/
│   ├── src/
│   │   ├── index.ts              # http server + Socket.IO on port 3001
│   │   ├── rooms.ts              # pure room logic (join/leave/isFull), easy to unit test
│   │   ├── events.ts             # shared event names + payload types
│   │   └── rooms.test.ts
│   └── test/
│       └── signaling.test.ts     # spins up server, connects 2-3 real clients
└── client/src/app/
    ├── app.config.ts
    ├── app.routes.ts
    ├── core/
    │   ├── models/
    │   │   ├── signal-message.ts       # copy of server/src/events.ts types
    │   │   ├── chat-message.ts
    │   │   └── media-item.ts
    │   └── services/
    │       ├── signaling.service.ts    # Socket.IO wrapper, typed events as Observables
    │       ├── media.service.ts        # getUserMedia, flip, mute, camera off, screen share
    │       ├── peer-connection.service.ts  # RTCPeerConnection lifecycle (the heart of the app)
    │       ├── call.service.ts         # orchestrates signaling + peer + media; exposes call state signals
    │       ├── recorder.service.ts     # MediaRecorder of the composed call
    │       ├── media-storage.service.ts# IndexedDB for snapshots/recordings
    │       └── *.spec.ts
    ├── features/
    │   ├── lobby/                      # create room / join by code, display name
    │   ├── room/
    │   │   ├── room.component.*        # remote video (large) + local video (picture-in-picture)
    │   │   ├── call-controls/          # mute, camera, flip, screen, record, snapshot, chat, hang up
    │   │   ├── chat-panel/             # text chat over RTCDataChannel
    │   │   ├── connection-status/      # chip showing state + debug info
    │   │   └── waiting-card/           # "Waiting for the other person… [Copy link]"
    │   └── gallery/                    # snapshots + recordings (grid + viewer dialog)
    └── shared/
        └── confirm-dialog/
```

---

## 6. Signaling Server (`server/`)

### 6.1 Events (`events.ts`, shared types)

| Direction        | Event         | Payload                                              | Meaning                                  |
| ---------------- | ------------- | ---------------------------------------------------- | ---------------------------------------- |
| client → server  | `join`        | `{ roomId, name }`                                   | Join a room                              |
| server → client  | `joined`      | `{ roomId, isInitiator: boolean, peerName?: string }`| You joined. `isInitiator` = you are first |
| server → client  | `peer-joined` | `{ name }`                                           | The other person arrived (sent to first) |
| server → client  | `room-full`   | `{ roomId }`                                         | Already 2 people                         |
| client ↔ server  | `signal`      | `{ description?: RTCSessionDescriptionInit, candidate?: RTCIceCandidateInit }` | Relayed as-is to the other peer |
| client → server  | `leave`       | `{}`                                                 | Hang up                                  |
| server → client  | `peer-left`   | `{}`                                                 | Other person left or disconnected        |

### 6.2 Rules
- Room IDs are short, human-friendly codes, for example `abc-defg-hij` (generated on the client).
- At most 2 sockets per room. On `disconnect`, remove the socket and emit `peer-left` to the remaining one.
- The server **never** inspects `signal` contents. It only forwards them to the other socket in the room.
- Validate payloads: `roomId` matches `/^[a-z0-9-]{3,32}$/` and `name` is 1–30 chars. Ignore invalid messages.
- Log join/leave/full events with the room ID only (no names) to the console.
- Port from `process.env.PORT ?? 3001`.

### 6.3 Server tests
- `rooms.test.ts`:
  - join adds a member
  - a third join is rejected
  - leave removes a member
  - an empty room is deleted
- `signaling.test.ts`:
  - start the server on a random port
  - connect clients A and B
  - assert A gets `peer-joined`
  - a `signal` from A arrives at B unchanged
  - a third client gets `room-full`
  - when B disconnects, A gets `peer-left`

---

## 7. Client: WebRTC Core (the learning part)

### 7.1 `MediaService`
- `localStream` signal.
- `start(constraints)`: `getUserMedia({ video: { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: { echoCancellation: true, noiseSuppression: true } })`.
- `toggleMic()` / `toggleCamera()`: set `track.enabled = false/true`. Explain in a comment why this is better than stopping the track: there is no renegotiation, and the other side just gets silence or black frames.
- `flip()`: get a new video track with the other `facingMode`, then call `PeerConnectionService.replaceVideoTrack(newTrack)`. Stop the old track.
- `startScreenShare()`:
  - call `getDisplayMedia({ video: true })` and **`replaceTrack`** it into the video sender
  - when the user stops sharing (`track.onended`), switch back to the camera
- `stopAll()`: stop every track.
- Errors map to `'permission-denied' | 'no-camera' | 'unsupported' | 'insecure-context' | 'unknown'`.

### 7.2 `PeerConnectionService`
- Config:

```ts
const config: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    // TURN from environment.ts if provided (section 9)
  ],
};
```

- `create()`:
  - creates `RTCPeerConnection`
  - adds every local track with `pc.addTrack(track, stream)`
  - wires up the handlers below

| Handler                     | Does                                                                 |
| --------------------------- | -------------------------------------------------------------------- |
| `onicecandidate`            | sends `{ candidate }` via signaling                                  |
| `ontrack`                   | sets `remoteStream` signal from `event.streams[0]`                   |
| `onconnectionstatechange`   | updates `connectionState` signal (`new`/`connecting`/`connected`/`disconnected`/`failed`/`closed`) |
| `oniceconnectionstatechange`| on `failed` → call `pc.restartIce()` and renegotiate once            |
| `ondatachannel`             | (callee) receives the chat channel                                   |

- **Roles (simple, explicit):**
  - The **first** person in the room (`isInitiator: true`) waits. On `peer-joined`, it creates the data channel `chat`, then `createOffer()` → `setLocalDescription()` → sends `{ description }`.
  - The **second** person waits for the offer: `setRemoteDescription(offer)` → `createAnswer()` → `setLocalDescription()` → sends `{ description }`.
- **ICE candidate queue:** if a candidate arrives before `setRemoteDescription`, store it in an array and add it after. Explain this in a comment: it's a common beginner bug.
- `replaceVideoTrack(track)`: `pc.getSenders().find(s => s.track?.kind === 'video')?.replaceTrack(track)`.
- `close()`: close the data channel and the pc, then reset all signals.
- `getStats()`: every 2s while connected, expose:
  - `{ roundTripTimeMs, bitrateKbps (in/out), packetsLost, frameWidth, frameHeight, fps, candidateType ('host'|'srflx'|'relay') }`
  - for the debug panel

### 7.3 `SignalingService`
- Connects with `io()` (same origin, via the proxy). Reconnection is enabled.
- Methods: `join(roomId, name)`, `sendSignal(msg)`, `leave()`.
- Typed Observables: `joined$`, `peerJoined$`, `roomFull$`, `signal$`, `peerLeft$`.

### 7.4 `CallService` (orchestrator)
- Call state signal: `'idle' | 'getting-media' | 'waiting' | 'connecting' | 'in-call' | 'reconnecting' | 'room-full' | 'peer-left' | 'ended' | 'error'`.
- Flow: get media → join → wait or connect → in call.
- On `peer-left`: close the pc, show "Other person left", and go back to `waiting`. The same room link still works when they rejoin, and a **new** pc is created then.
- `hangUp()`: `leave()`, close the pc, stop the media, go to the lobby.
- Also handle `beforeunload` and `pagehide` → `leave()`.

### 7.5 Chat over `RTCDataChannel`
- Channel `chat`, ordered.
- Messages: `{ id, from: name, text, sentAt }` as JSON, max 1000 chars.
- No server storage. Chat is lost when the call ends (explain why in the README: it is peer-to-peer only).
- Show an unread badge on the chat button when the panel is closed.

### 7.6 Snapshot & recording
- **Snapshot:** draw the **remote** video, with the local video as a small inset, onto a canvas → JPEG → `MediaStorageService.save`.
- **Recording:**
  - draw both videos on a canvas each frame (`requestAnimationFrame`) and call `canvas.captureStream(30)`
  - mix both audio tracks with `AudioContext` + `MediaStreamAudioDestinationNode`
  - record with `MediaRecorder`, using the first supported of `video/webm;codecs=vp9,opus`, `video/webm`, `video/mp4`
  - save to IndexedDB with its duration and thumbnail
- While recording, show a red "REC 00:42" chip, and **send a data-channel message so the other person sees "being recorded"**. This is a consent and courtesy requirement.

---

## 8. UI (Angular Material)

### 8.1 Lobby (`/`)
- `mat-card` with:
  - a "Your name" `mat-form-field`, remembered in localStorage
  - a **New call** `mat-flat-button`: generates a room ID and navigates to `/room/:id`
  - a "Join with code" field with a **Join** button
- A camera preview with mic/camera toggles before joining (a "green room").

### 8.2 Room (`/room/:id`)
- **Remote video** fills the screen (`object-fit: contain` on desktop, `cover` on mobile).
- **Local video** is a small draggable picture-in-picture tile in a corner, mirrored, with a `videocam_off` placeholder when the camera is off.
- **Waiting card** (`waiting` state):
  - "Waiting for someone to join…"
  - the room link and a **Copy link** button (`Clipboard` from `@angular/cdk/clipboard`, then a snackbar "Link copied")
  - a **Share** button (`navigator.share`) when available
- **Controls bar** (bottom, auto-hides after 3s of no movement on desktop) with round `mat-fab`/`mat-mini-fab`s:
  - mic (`mic` / `mic_off`)
  - camera (`videocam` / `videocam_off`)
  - flip (`cameraswitch`, mobile only)
  - screen share (`present_to_all`, desktop only, hidden where `getDisplayMedia` is missing)
  - snapshot (`photo_camera`)
  - record (`radio_button_checked`)
  - chat (`chat`, with a `matBadge` for unread messages)
  - hang up (`call_end`, red, `color="warn"`)
- Every control has an `aria-label` and a `matTooltip`.
- **Remote state indicators:** show a `mic_off` icon on the remote video when the remote mic is muted. Send mute/camera state over the data channel as `{ type: 'state', mic, cam }`.
- **Connection status:**
  - a `mat-chip` (Connecting… / Connected / Reconnecting… / Poor connection when RTT > 400ms)
  - clicking it opens a **debug panel** (`mat-expansion-panel` or bottom sheet) with the `getStats()` numbers and the candidate type, explained in plain words (for example "relay = going through a TURN server")
- **Chat panel:**
  - side `mat-sidenav` (`position="end"`) on desktop, full-screen bottom sheet on mobile
  - message list plus an input with a send button
- **Snackbars:** "Name joined", "Name left", "Snapshot saved", "Recording saved", and errors.
- **Room-full / error states:** a `mat-card` with an explanation and a "Back to lobby" button.

### 8.3 Gallery (`/gallery`)
- Grid of snapshots and recordings: thumbnails, a play icon, and the duration.
- Viewer `MatDialog` with download, share, and delete (with confirmation).
- Revoke all object URLs.

### 8.4 Shell
- `mat-toolbar` with the app name, a Gallery link, and a light/dark toggle.
- On the room route, hide the toolbar to maximize the video.
- Mobile-first. Works at 360px width.

---

## 9. TURN (optional, explain in README)

- Without TURN, calls fail for some users on strict or corporate networks and on some mobile carriers. With TURN they work, but media goes through the relay.
- `environment.ts` has `turn?: { urls: string; username: string; credential: string }`. When set, add it to `iceServers`.
- README section:
  - how to run **coturn** in Docker locally
  - how to test with `iceTransportPolicy: 'relay'` (a debug toggle in the debug panel) to **force** TURN and confirm it works
- Do **not** hard-code any third-party TURN credentials.

---

## 10. Tests

- **Server:** section 6.3.
- **Client** (mock `RTCPeerConnection`, `getUserMedia`, and the Socket.IO client):
  - `SignalingService`: emits typed events, `join` sends the correct payload
  - `PeerConnectionService`:
    - the initiator creates an offer after `peer-joined`
    - the callee answers an offer
    - ICE candidates received before the remote description are queued, then applied
    - `replaceVideoTrack` calls `sender.replaceTrack`
  - `CallService`: state transitions `idle → getting-media → waiting → connecting → in-call → peer-left → waiting`, and `hangUp → ended`
  - `MediaService`: `toggleMic` flips `track.enabled`; errors map correctly
  - `MediaStorageService`: with `fake-indexeddb`, save/getAll/delete
  - `RoomComponent`: shows the waiting card in `waiting`, and the controls in `in-call`. Hang up navigates to `/`.
- All tests pass with `npm --prefix server test` and `npm --prefix client test -- --watch=false`.

---

## 11. Milestones (build in this order; stop after each)

Each milestone follows section 0: **plan mode → my approval → build → tests pass → commits → tag `milestone-N` → stop and report.** Milestone 0 (the setup in section 4) follows the same flow.

| # | Milestone | What I should be able to test |
|---|-----------|-------------------------------|
| 0 | **Scaffold** (section 4): repo, server, client, `.gitignore`, first commit | `npm run dev` starts both projects. `git log` shows the scaffold commit. |
| 1 | **Signaling server** + its tests | `npm --prefix server test` passes. Explain the room logic. |
| 2 | **Angular shell + lobby + local preview** (`MediaService`) | I see my camera, and mic/camera toggles work. |
| 3 | **Connect two tabs** (`SignalingService`, `PeerConnectionService`, `CallService`), no UI polish | Two browser tabs on the same PC see each other. Log every signaling step to the console with emoji prefixes so I can follow the flow. |
| 4 | **Room UI**: waiting card, copy link, controls, hang up, peer-left / room-full | A full call between two tabs, then rejoining after hang-up. |
| 5 | **Phone test over HTTPS** (`npm run dev:https`) | The call works between my PC and my phone on the same Wi-Fi. |
| 6 | **Flip camera + screen share** (`replaceTrack`) | Switching without the call dropping. |
| 7 | **Data channel**: chat + remote mute indicators | Chat messages and the mic-off icon on the other side. |
| 8 | **Connection status + debug stats panel** | I can see RTT, bitrate, and candidate type. Force-relay toggle (if TURN is set). |
| 9 | **Snapshot + recording + gallery** | Saved items persist after reload. The other side sees "being recorded". |
| 10 | **Tests, README, polish, acceptance check** | Everything in section 13. |

After each milestone, also give me **one short exercise** to try myself (for example "log `pc.signalingState` at each step and predict the order before running").

---

## 12. README.md

1. What the app does, plus the diagram from section 2 with explanations of signaling, SDP offer/answer, ICE, STUN, and TURN in plain words.
2. Run locally:
   - `npm install` in the root, `server/`, and `client/`
   - `npm run dev`
   - open `http://localhost:4200` in **two tabs**
3. Phone testing:
   - `npm run dev:https`
   - open `https://<PC-LAN-IP>:4200` on the phone and accept the certificate
   - explain why HTTPS is required for the camera
4. Common problems:
   - black remote video → check `ontrack`, and add `muted`/`playsinline` for autoplay
   - stuck at "connecting" → firewall or NAT; you need TURN
   - echo → use headphones, or check `echoCancellation`
   - one-way audio
5. Deploying later:
   - the client goes to any static HTTPS host
   - the server goes to any Node host with WebSocket support (Render, Fly.io, Railway)
   - set the client's signaling URL via `environment.prod.ts`
   - you need TURN in production
6. What's next (not built): group calls with an SFU (for example LiveKit or mediasoup), and why mesh breaks past about 4 people.
7. "Decisions" section.

---

## 13. Acceptance Criteria

- [ ] `npm run dev` starts both the server and the client. Two tabs can complete a call.
- [ ] A call works between a PC and a phone over HTTPS on the same Wi-Fi.
- [ ] A third participant gets "Room is full".
- [ ] Mute, camera off, flip, and screen share work **without the call dropping**. The remote side sees the mute indicator.
- [ ] Chat works both ways, with an unread badge.
- [ ] Hang up, a closed tab, or lost network on one side → the other side sees "left", and can be rejoined using the same link.
- [ ] The connection status chip and debug stats update live.
- [ ] Snapshot and recording save to IndexedDB, appear in the gallery after reload, and the other side is notified of recording.
- [ ] No WebRTC wrapper libraries are used.
- [ ] All server and client tests pass. The client `ng build` succeeds.
- [ ] Camera and mic turn off (the browser indicator goes away) after hang-up.
- [ ] No object URL leaks. All tracks are stopped on leave.
- [ ] Git history has small Conventional Commits for every milestone, tags `milestone-0` … `milestone-10`, a clean `git status`, and no secrets or build output committed.

---

## 14. Out of Scope

Group calls, accounts/auth, server-side chat history, end-to-end encryption beyond WebRTC's built-in DTLS-SRTP (explain in the README that 1-to-1 WebRTC media is already encrypted), push notifications, and native apps.
