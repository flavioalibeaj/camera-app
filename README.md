# Camera & video chat

An installable Angular PWA for taking photos and recording videos with your device camera, plus **1-to-1 video calls** built with raw WebRTC. Photos, videos and call recordings are saved **only on this device**, in IndexedDB. There is no account and no upload. The only server is a small signaling server that introduces the two browsers to each other; the call itself goes browser to browser (section 8).

Built with Angular 22 (standalone components, signals, zoneless), Angular Material 3, `idb`, `@angular/service-worker`, and for calls `socket.io` / `socket.io-client`. No WebRTC wrapper library: `RTCPeerConnection` is used directly.

## 1. Features

- **Photo capture** at the camera's native resolution. Photos are saved as JPEG (quality 0.9).
- **Video recording** with audio. The app falls back to video-only if no microphone is available. Format is WebM on Chromium/Firefox and MP4 on Safari.
- **Front/rear camera switching.** The selfie preview is mirrored, but saved photos are not.
- **720p / 1080p** resolution picker.
- **Keyboard shortcuts:** <kbd>Space</kbd> = shutter, <kbd>F</kbd> = switch camera.
- **Gallery:**
  - Filter chips (All / Photos / Videos) with counts.
  - Lazy-loaded thumbnails. The grid never loads full files.
  - Video duration badges.
  - Relative-date tooltips.
- **Bulk select and delete**, with a confirmation dialog and a 5-second **Undo**.
- **Full-screen viewer:**
  - Previous/next by arrows, swipe, or <kbd>←</kbd> <kbd>→</kbd>.
  - Download (`IMG_YYYYMMDD_HHmmss.jpg` / `VID_….webm|mp4`).
  - Share, on devices that can share files.
  - Delete.
- **Storage meter** in the toolbar, plus a request for persistent storage on the first save.
- **Themes:** light, dark, and follow-system.
- **Layout:** bottom navigation on phones, side navigation on tablets and desktops.
- **Offline:** installable PWA, and the gallery works offline.
- **Accessibility:**
  - Labelled icon buttons with tooltips.
  - 48px touch targets and visible focus.
  - Screen-reader announcements when recording starts and stops.
  - Honors `prefers-reduced-motion`.

- **Video calls** (1-to-1, section 8):
  - Rooms with shareable links (`/room/abc-defg-hij`); a third person gets "This room is full".
  - Mute, camera off, front/back camera flip and screen share, all **without dropping the call**.
  - Text chat over a WebRTC data channel, with an unread badge. The other side sees your mute / camera-off / sharing / recording state.
  - Connection status chip with live stats (round trip, bitrate, path type), optional TURN server and a "Force relay" switch.
  - Call snapshots and recordings (both videos and both voices) saved to the gallery. The other person is told they are being recorded.
  - Rejoin with the same link after a hang-up, a closed tab or a dropped network.

### Screenshots

_Placeholder: add screenshots of the camera screen, gallery and viewer (light and dark) here._

## 2. Setup

```bash
npm install
npx ng serve
```

Open <http://localhost:4200>. The browser treats `localhost` as a secure context, so the camera works there without HTTPS.

Run the unit tests (Vitest + jsdom, `fake-indexeddb`, Material harnesses):

```bash
npx ng test --watch=false
```

## 3. Testing on a phone

Browsers only allow camera access on **HTTPS or `localhost`**. An address like `http://192.168.x.x` does not qualify. To serve over HTTPS on your local network:

```bash
npx ng serve --ssl --host 0.0.0.0
```

1. Find your PC's LAN IP (`ipconfig` on Windows, `ip addr` / `ifconfig` on macOS and Linux).
2. On the phone, connected to the same Wi-Fi, open `https://<PC-LAN-IP>:4200`.
3. Accept the self-signed certificate warning. On Chrome, tap "Advanced" → "Proceed". On Safari, tap "Show Details" → "visit this website".
4. Allow camera and microphone access when prompted.

If the app shows "A secure connection is required", you opened it over plain HTTP.

For **video calls** between your PC and your phone, use `npm run dev:https` instead. See "Video call on your phone" in section 8.

## 4. Production build

```bash
npx ng build
```

The output is in `dist/camera-app/browser`. Serve it over HTTPS, for example:

```bash
npx http-server dist/camera-app/browser -S -C cert.pem -K key.pem
```

The service worker (offline support and install prompt) only runs in the production build, served over HTTPS or from `localhost`. Your server also needs to fall back to `index.html` for deep links such as `/gallery`. With `http-server`, open the root URL. Configure the fallback on any other host.

## 5. Browser notes

- **Safari / iOS records MP4, not WebM.** The app picks the first format `MediaRecorder` supports from `video/webm;codecs=vp9,opus`, `video/webm;codecs=vp8,opus`, `video/webm`, `video/mp4`, and saves files with the matching extension.
- **iOS may evict IndexedDB data** when the app is not installed to the home screen. Use Share → "Add to Home Screen" to keep your media.
- **Sharing files with `navigator.share` works mainly on mobile browsers.** The Share button only appears when `navigator.canShare({ files })` returns true.
- WebM files from `MediaRecorder` often report an unknown duration (`Infinity`). The app works around this when it builds the thumbnail, so the duration shown is correct.
- Firefox does not support the `camera` permission query. The app then learns the permission state from the first `getUserMedia` call.

## 6. Storage notes

- Your photos and videos are stored **only in this browser, on this device**. They are not synced or backed up.
- **Clearing site data** (or browsing data) for this site **deletes them all permanently**. Download anything you want to keep.
- Browsers cap storage at a share of free disk space. The toolbar bar shows usage against that quota (hover or focus it for the numbers).
- On the first save, the app asks the browser to make storage persistent (`navigator.storage.persist()`), so it's less likely to be evicted.

## 7. Decisions

These are choices made where the spec was silent, unclear, or didn't match the installed Angular version.

1. **Project scaffold.** The workspace already existed (created with Angular CLI 22.3), so `ng new` was skipped. The other setup commands from the spec were run as written.
2. **File names.** Angular 22 generates `app.ts` / `app.html`. These were replaced with the spec's `app.component.ts` naming, and the scaffold `app.spec.ts` was removed.
3. **No `provideAnimationsAsync()`.** It is deprecated as of Angular 20.2. Angular Material 20+ no longer depends on `@angular/animations`, and `ng add @angular/material` did not install it. `provideZonelessChangeDetection()` is included (zoneless is the v22 default anyway).
4. **Theme toggle and three modes.**
   - The toolbar button switches to the opposite of the theme currently shown (light ↔ dark).
   - The default mode is **System**. It can be selected again from the toolbar's ⋮ menu, which lists System / Light / Dark.
   - Dark mode is a `.dark-theme` class plus `color-scheme: dark` on `<html>`. `mat.theme()` emits `light-dark()` tokens, so this one switch changes every Material and custom color.
5. **Undo uses `restore(items)`.** `save()` creates a new id and thumbnail, so Undo can't use it to bring the originals back. Undo instead puts the original items back unchanged in one transaction. This method is not in the spec's API table.
6. **Switching cameras on single-camera devices.** Before switching, `flip()` counts `videoinput` devices. With fewer than two, it changes nothing and the camera screen shows "No other camera available". If restarting with the other camera fails, the app switches back to the previous one.
7. **Bottom navigation.** A `mat-icon-button` has no room for a label below the icon. The handset nav uses `mat-button` links styled as Material 3 navigation-bar items: an icon in an active indicator pill, a label underneath, and a 64px-tall touch target.
8. **Resolution constraints.** 720p means 1280×720 and 1080p means 1920×1080, both passed as `ideal` values. This way cameras that can't reach them still start instead of throwing `OverconstrainedError`.
9. **Audio fallback.** If `getUserMedia` with audio fails for any reason, the app retries once with video only, and the error from that retry is the one shown. This handles devices without a microphone (`NotFoundError`) and browsers where only the microphone is blocked.
10. **Mirroring.** The preview is mirrored with CSS only when the active track reports (or was asked for) `facingMode: 'user'`. Captured frames are drawn from the raw video and are never mirrored, so saved photos are already un-mirrored.
11. **Offline icons and fonts.** Material Symbols and Roboto come from Google Fonts. A `dataGroups` entry in `ngsw-config.json` (`performance` strategy) caches them, so icons still work offline after the first online visit.
12. **Bundle budget.**
    - The warning budget for the initial bundle was raised from 500 kB to **750 kB**. The shell's always-visible Material modules (sidenav, toolbar, menu, tooltip, progress bar) take the initial bundle to about 630 kB raw, about 138 kB over the wire.
    - The 1 MB error budget is unchanged.
    - The camera and gallery screens are lazy-loaded.
13. **`ThumbnailService`** is `providedIn: 'root'`. `fromImage()` returns the data URL as the spec says. Photo width and height come from the video frame and are passed to `save()` as `meta`. Thumbnails are JPEG at quality 0.8, at most 320px. If thumbnail generation fails, the capture is still saved and the tile shows a placeholder icon.
14. **Permission card visibility.** The card appears when there is a camera error, when permission is `denied` or `unsupported`, or when the camera is simply not running. A spinner shows while `getUserMedia` is pending. The "Grant access" button retries `start()`.
15. **Recording when leaving.** If the page is hidden or you navigate away mid-recording, the recording is finished and saved first, and then the camera is released.
16. **Keyboard shortcuts** are ignored while focus is on a button, a link, a form field, or inside a menu or dialog. This avoids double triggers, since Space already activates a focused button. Arrow keys in the viewer are ignored while a `<video>` has focus, so they still seek.
17. **Data model additions.** `MediaMeta` (optional `save()` metadata) and `StorageUsage` types live next to `MediaItem`. `CameraService` also exposes `starting` and `hasAudio` signals and a `setResolution()` method.
18. **`strict: true` and `strictTemplates: true`** are set explicitly in `tsconfig.json`.
19. **Camera snackbars appear at the top.** At the default bottom-centre position they covered the mode toggle and shutter for several seconds after every capture. Gallery snackbars ("Deleted" / Undo) stay at the bottom.

## 8. Video chat

1-to-1 video calls built into this app with **raw WebRTC** (no wrapper libraries), following `ANGULAR_VIDEO_CHAT_SPEC.md` milestone by milestone. Each milestone is tagged in git (`milestone-0` … `milestone-10`), so `git log --oneline milestone-3..milestone-4` shows exactly what one step added.

### How the pieces fit

- **This Angular app** is the client.
- **`server/`** is a small Node + Socket.IO **signaling server** on port 3001. It only passes small JSON messages (offers, answers, ICE candidates) between the two browsers. Audio and video never go through it.
- **`proxy.conf.json`** makes `ng serve` forward `/socket.io` (including WebSockets) to the server. The browser only ever talks to its own origin, so there is no CORS setup and, later over HTTPS, no mixed-content errors.

### Run it

```bash
npm install                    # client (repo root)
npm --prefix server install    # signaling server
npm run dev                    # starts server + client together
```

Then open <http://localhost:4200/call> in **two tabs**: start a call in one, paste the link into the other. (The spec puts the client in a `client/` folder; here the repo root *is* the client, so there are two `npm install`s, not three.) `npm run dev:https` does the same over HTTPS on your LAN, for phone testing. `npm run dev:turn` and `npm run dev:https:turn` add your own TURN server (see "STUN, TURN and the debug panel").

Checks:

```bash
npm test -- --watch=false        # client tests
npm run build                    # client build
npm --prefix server test         # server tests
npm --prefix server run build    # server build
```

### The signaling server

The server lives in `server/src/`:

| File | Job |
|---|---|
| `events.ts` | The contract: event names, payload types, and validators. The Angular client will keep a copy. |
| `rooms.ts` | Pure "who is in which room" logic. Max 2 people, empty rooms deleted. No sockets, so it's easy to test. |
| `signaling.ts` | Connects Socket.IO events to the room rules. |
| `index.ts` | Starts the HTTP server on `PORT` (default 3001). |

| Direction | Event | Payload | Meaning |
|---|---|---|---|
| browser → server | `join` | `{ roomId, name }` | Join a room |
| server → browser | `joined` | `{ roomId, isInitiator, peerName? }` | You're in. `isInitiator: true` means you're first, so wait. |
| server → browser | `peer-joined` | `{ name }` | Someone arrived. **This is your cue to create the offer.** |
| server → browser | `room-full` | `{ roomId }` | 2 people are already in the room |
| both ways | `signal` | `{ description? , candidate? }` | Offer, answer, or ICE candidate, forwarded **untouched** to the other person |
| browser → server | `leave` | none | Hang up |
| server → browser | `peer-left` | none | The other person hung up, closed the tab, or lost the network |

Rules:
- Room IDs match `/^[a-z0-9-]{3,32}$/`, and names are 1–30 characters. Invalid messages are ignored silently.
- The server never reads what's inside a `signal`. It only forwards it.
- `disconnect` cleans up exactly like `leave`, because a closed tab never says goodbye.
- Logs show room IDs only, never names.

**Try it by hand:** run `npm --prefix server run dev`, then in a second terminal run `npm --prefix server run try-room`. Three fake clients join `abc-123`:
- Alice gets `isInitiator: true`.
- Bob gets `peerName: "Alice"`, and Alice gets `peer-joined`.
- Carol gets `room-full`.

The server prints `🚪 join … (1/2)`, then `(2/2)`, `🚫 full`, and two `🚶 leave` lines when the script exits.

### The lobby and your local media

`/call` is the "green room".
- You see yourself, mirrored, with mic and camera toggles.
- You pick a name, which is remembered in `localStorage`.
- Then you click **New call**, or paste a code or link into **Join**.

`MediaService` (`src/app/core/services/media.service.ts`) owns your camera and mic:
- `start()` calls `getUserMedia` with `ideal` 1280×720 and echo cancellation plus noise suppression. If there's no microphone, it falls back to video only.
- **Mute / camera off** set `track.enabled = false`. They don't call `track.stop()`. The track stays connected, so a live call never needs a new offer and answer. The other person just gets silence or black frames, and turning it back on is instant. That's also why the camera light stays on while the camera is "off".
- `stopAll()` really releases the devices, and the light goes off.

The stream is **handed over** from the lobby to the room, so you start the call muted if you muted in the lobby. Leaving the lobby for anywhere else releases the camera.

### How a call connects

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

- **Signaling** means passing small JSON messages through our Socket.IO server so the two browsers can find each other. The video **never** goes through it.
- **SDP offer and answer.** SDP is a text description of what each side will send and can receive: tracks, codecs, the `chat` data channel, and encryption fingerprints.
  - `setLocalDescription` means "this is my side".
  - `setRemoteDescription` means "this is your side".
  - When both sides have both, they agree on how to talk.
- **ICE candidates** are possible network paths. Each browser discovers them one by one and sends each to the other side right away ("trickle ICE"). The browsers then test pairs of paths until one works.
  - `host` is your LAN address.
  - `srflx` is your public address, found by asking a **STUN** server (`stun.l.google.com`).
  - `relay` is a **TURN** server that forwards the media. This is optional and covered later.
- **Candidates can arrive before the offer**, because they travel separately. Adding one before `setRemoteDescription` throws, so `PeerConnectionService` queues early candidates and applies them right after. This is the most common beginner bug.
- **Three state machines** are shown in the room, so you can watch the connection come alive:

  | State | What it tracks | Typical path |
  |---|---|---|
  | `signalingState` | the offer/answer exchange | `stable` → `have-local-offer` (caller) or `have-remote-offer` (callee) → `stable` |
  | `iceConnectionState` | the search for a working network path | `new` → `checking` → `connected` |
  | `connectionState` | the overall result | `new` → `connecting` → `connected` |

Every step is logged in DevTools → Console, with emoji prefixes:

| Emoji | Step |
|---|---|
| 🚪 | join |
| 👋 | peer joined or left |
| 🆕 | new `RTCPeerConnection` |
| 📤 / 📥 | send / receive an offer or answer |
| 🧊 | ICE candidate |
| ⏳ | candidate queued |
| 🧭 / ❄️ / 🔗 | signaling, ICE, and connection state changes |
| 🎥 | remote track arrived |
| ✅ | in call |
| 🛑 | connection closed |

`chrome://webrtc-internals` shows the same flow from the browser's side.

**Try it in two tabs.**
1. Run `npm run dev`. In the first tab, open <http://localhost:4200/call>, enter a name, and click **New call**.
2. Open the same URL in a second tab.
3. Mute one tab, or wear headphones. Otherwise the two tabs feed each other's audio back and howl.

**If the remote video stays black:** check for the 🎥 lines in the console. If they are missing, `ontrack` never fired. If the video is there but silent, the browser blocked autoplay with sound, so click **Click to start audio**.

### The room

The app's toolbar and navigation are hidden in a room, so the video gets the whole screen. What you see depends on the call state:

| State | Screen |
|---|---|
| waiting | **Waiting card** with the link, plus **Copy link** and **Share** (Share only appears where the Web Share API exists, mostly on phones) |
| connecting | "Connecting to Bob…" |
| in call | The other person fills the screen. Your own video is a small tile you can **drag** anywhere. It is mirrored for the selfie camera only. A `mic_off` icon next to their name means they're muted. If their camera is off, you see their initial instead of a black picture. |
| reconnecting | A red "Reconnecting…" banner over the video |
| peer left | "Bob left", then the waiting card again. The same link still works. |
| room full | A card explaining that the room is full, with **Back to lobby** |
| camera error | The permission card, with **Retry** and **Back to lobby** |

More details:
- **Controls bar**: mic, camera, switch camera (phones and tablets with two cameras), share screen (desktop), chat (with an unread badge, once the data channel is open), and hang up. On desktop it fades out after 3 seconds without mouse or keyboard activity during a call. It never fades while keyboard focus is inside it, and it never fades on touch screens.
- **Snackbars** show "Bob joined" and "Bob left".
- **Hang up** takes you to the lobby with the room code already filled in, so rejoining is one click.
- **Opening a room link without a name** also lands in the lobby with the code filled in.

### Flip camera and screen share

Both features change **what video you send** without touching the call, using `RTCRtpSender.replaceTrack()`:

```
pc.getSenders()  →  [ sender(audio: mic), sender(video: camera) ]
                                              │
                    replaceTrack(back camera / screen / camera again)
```

- Every track added with `addTrack` gets an **RTCRtpSender**, the object that encodes and sends that one track. `replaceTrack(newTrack)` swaps its source in place.
- There's **no renegotiation**: no new offer or answer goes through the signaling server, and the connection stays `connected`. The other side keeps the same remote stream and simply starts receiving different frames.
- The alternative, `removeTrack` followed by `addTrack`, changes the session description. It needs a full offer/answer round trip, and the video freezes meanwhile.

**Switch camera** (`cameraswitch`, phones and tablets with two cameras):
1. Stop the current camera **first**. Most phones can't run both cameras at once, so opening the second one fails while the first is open.
2. Open the other one with `facingMode: 'environment'` (or `'user'`). The microphone is not touched, so the other person keeps hearing you.
3. Call `replaceTrack(newCameraTrack)`. If the other camera can't be opened, the previous one is reopened and a snackbar says "Couldn't switch camera".

Your tile is mirrored for the selfie camera only. Mirroring is CSS, display-only: the other person always sees you unmirrored.

**Share screen** (`present_to_all`, desktop):
- `getDisplayMedia({ video: true })` opens the browser's picker. A page can never capture your screen without it. Cancelling the picker just does nothing.
- The screen track gets `contentHint = 'detail'`. That asks the encoder to keep text sharp, and to drop frame rate rather than resolution.
- Stop with the button, or with the browser's own **Stop sharing** bar (the track's `ended` event). Either way, the camera is put back with `replaceTrack`.
- The camera stays open while you share. Switching back is instant, but its light stays on.
- If someone joins while you're sharing, their new connection gets the screen straight away.

To watch it happen, open `chrome://webrtc-internals` during a call. While flipping or sharing, no new `createOffer` or `setRemoteDescription` appears, and the connection state stays `connected`.

### Chat and the data channel

Besides audio and video, the peer connection carries an **`RTCDataChannel`** called `chat`. It sends any data (here, small JSON strings) over the **same peer-to-peer, encrypted connection** as the media. The signaling server never sees it.

- **Who creates it.** Only the offerer calls `createDataChannel('chat')`, before `createOffer()`, so the offer describes it. The answerer receives it through `ondatachannel`. If both sides created one, you'd get two channels.
- **Reliability.** It's opened `ordered` and reliable: like TCP, every message arrives, in order. A game would use `ordered: false, maxRetransmits: 0` instead: like UDP, a late position update is worthless.
- **Already open.** The answerer may get the channel when it is *already* `open`, so no `open` event will ever fire. `ChatService` checks `readyState` when it attaches.

Two kinds of messages share the channel, so each one has a `type`:

```jsonc
{ "type": "chat",  "id": "…uuid…", "from": "Bob", "text": "Hi!", "sentAt": 1764950400000 }
{ "type": "state", "mic": false, "cam": true, "screen": false, "recording": false }
```

- **`state`** is sent when the channel opens and again on every change: mute, camera off, screen share, recording. It always carries the **full state**, not "mic toggled", so a missed message can't leave the other side wrong for the rest of the call. The room uses it for the `mic_off` icon, the camera-off avatar, and showing a shared screen whole (`object-fit: contain`, even on a phone).
- **Untrusted input.** Everything on the channel comes from another browser. `parseDataMessage()` checks the type of every field, caps text at 1000 characters and names at 30, and drops anything else. Messages are rendered with `{{ }}`, which escapes HTML, so a message can never inject markup.
- **Chat is lost when the call ends.** This is on purpose: the messages only ever exist in the two browsers. There is no server copy, so there's nothing to reload after a refresh, and nothing a server could leak. Hang up, or a new person joining (a new channel), starts a clean chat.

**The chat panel** is a `mat-sidenav` on the right: beside the video on desktop, over it at full width on a phone. **Enter** sends and **Shift+Enter** adds a new line. While the panel is closed, the chat button shows an unread badge; its label also says the count ("Open chat (2 unread)"), for screen readers. The message list is a `role="log"` live region, so new messages are announced.

### STUN, TURN and the debug panel

**The status chip** (top right during a call) shows *Connecting…*, *Connected*, *Poor connection* (round trip over 400 ms), or *Reconnecting…*. Click it to see **connection details**, read from `pc.getStats()` every 2 seconds while connected:

| Line | Meaning |
|---|---|
| Path | The candidate types of the chosen pair: your side ↔ their side |
| Round trip | Time for a packet to get there and back. Above ~400 ms, people start talking over each other. |
| Bitrate | Kilobits per second received ↓ and sent ↑ (audio + video) |
| Packets lost | Packets that never arrived since the call started |
| Video received | The resolution and frame rate you're getting |

**How `getStats()` works.** It returns a report of entries linked by ids: the `transport` names the `selectedCandidatePairId`, that `candidate-pair` points to a `local-candidate` and a `remote-candidate`, and each sent or received track has an `outbound-rtp` / `inbound-rtp` entry. The byte counters are running totals, so a bitrate is the difference between two samples. All of this is in `summarizeStats()` (`core/utils/rtc-stats.util.ts`).

**Candidate types**, the "Path" line:
- **host**: an address on your own network card. `host ↔ host` = the same LAN.
- **srflx** (server-reflexive): your router's *public* address, as a **STUN** server saw it. Lets two homes connect directly.
- **prflx** (peer-reflexive): an address found during the connectivity checks themselves.
- **relay**: an address on a **TURN** server. All media goes *through* that server.

**Why TURN.** Some networks make direct paths impossible: symmetric NATs (common on mobile carriers), corporate firewalls that only allow outgoing TCP/443, and guest Wi-Fi with client isolation. A TURN server relays the media instead. It costs the server's bandwidth, but it's still end-to-end encrypted (DTLS-SRTP): the relay forwards packets it cannot read. STUN alone is enough on most home networks, so TURN is optional here (spec §9).

**Try it with a local coturn** (Docker). Replace `192.168.1.42` with your PC's LAN IP (`npm run dev:https` prints it):

```bash
docker run -d --name coturn -p 3478:3478 -p 3478:3478/udp -p 49160-49200:49160-49200/udp coturn/coturn -n --log-file=stdout --lt-cred-mech --fingerprint --realm=video-chat.local --user=demo:change-me --listening-port=3478 --min-port=49160 --max-port=49200 --external-ip=192.168.1.42
```

- `--lt-cred-mech --user=demo:change-me`: a username and password. Use your own.
- `--min-port/--max-port`: the UDP ports used for relayed media. They are published with `-p` so other devices can reach them.
- `--external-ip`: the address coturn puts in its *relay* candidates. Inside Docker it only knows its container address, which nothing outside can reach.

Then:

1. Copy `src/environments/environment.turn.example.ts` to **`src/environments/environment.turn.ts`**, and fill in `urls: 'turn:<your LAN IP>:3478'` plus the same username and password. This file is **git-ignored**.
2. Run `npm run dev:turn` (or `npm run dev:https:turn` for your phone). The `turn` build configuration swaps `environment.ts` for your file (`fileReplacements` in `angular.json`).
3. Start a call, open the details, and switch on **Force relay (TURN only)**. Within a few seconds the path becomes `relay ↔ …`, without hanging up.
   - Force relay sets `iceTransportPolicy: 'relay'`, which keeps only TURN candidates. That's the honest test, because with a direct path available, ICE would never pick the relay.
   - Mid-call, the switch calls `pc.setConfiguration()`, then `pc.restartIce()`, then sends a new offer.
   - If the call never connects with it on, your TURN server isn't reachable. Check the ports, the firewall, and `--external-ip`.
4. Stop it with `docker rm -f coturn`.

**Credentials never go in git.** The committed `environment.ts` always has `turn: undefined`. A TURN password in a front-end bundle is readable by anyone who uses the app, so a long-lived password is only acceptable for local testing. Real deployments give each user **short-lived** credentials, minted by their own server (coturn's `--use-auth-secret` "TURN REST API"). The signaling server could hand them out when someone joins the room.

### Snapshots and recordings

During a call, two more buttons appear: **Snapshot** (`photo_camera`) and **Record** (`radio_button_checked`; `stop` while recording). Both save to the same IndexedDB store as the camera's photos and videos, so they show up in **the gallery** (`/gallery`) and survive a reload. The snackbar's **View** opens it.

**One picture from two videos.** A snapshot draws the other person's video onto a `<canvas>`, *contained* (letterboxed, never cropped), then yours as a small inset in the bottom-right corner, and encodes it with `canvas.toBlob('image/jpeg')`. Your inset is **not mirrored**: that's how the other person sees you. It's left out while your camera is off. (`drawCallFrame()` in `core/utils/call-composite.util.ts`.)

**A recording is a stream we build ourselves.** `MediaRecorder` records ONE `MediaStream`, but a call is two videos and two voices (`RecorderService`):

1. **Video:** the same drawing runs every frame (`requestAnimationFrame`), and `canvas.captureStream(30)` turns the canvas into a video track.
2. **Audio:** WebAudio mixes the tracks. Each audio track (theirs, your mic) becomes a `createMediaStreamSource()` connected to one `MediaStreamAudioDestinationNode`, whose `.stream` has a single mixed track. A muted mic is silence (`track.enabled = false`), so muting is respected in the recording too.
3. **Record** `new MediaStream([canvasTrack, mixedAudioTrack])` with the first type the browser supports: `video/webm;codecs=vp9,opus`, `…vp8,opus`, `video/webm`, `video/mp4` (Safari). A chunk arrives every second.
4. **Stop:** the chunks become one `Blob`, saved with its duration; the storage service makes the thumbnail.

The two videos are drawn from hidden `<video>` elements that the service keeps on the *current* streams, so flipping the camera or sharing your screen mid-recording just changes the picture: the recording carries on.

**The canvas size is fixed for the whole recording.** It's taken from their video when you press record (at most 1280 px on the long side, in even numbers, which encoders prefer). Resizing a canvas mid-recording breaks `MediaRecorder` in some browsers, so a later screen share is letterboxed into the same frame instead.

**A recording is never lost.** It is stopped and saved when you press stop, when you hang up, when the other person leaves, and when you leave the page.

**The other person always knows.** The `state` message on the data channel carries `recording: true` while you record, so their screen shows a red **"Alice is recording this call"**. Since `state` is always the full state, sent again when the channel opens, nobody can miss it. Being recorded without knowing is a consent problem (and illegal in some places), so this isn't optional. Your own screen shows a blinking **REC 00:42** chip; screen readers hear "Recording" once, not every second.

**Known limit: background tabs.** Browsers pause `requestAnimationFrame` in a hidden tab, so the recorded picture freezes while the tab is in the background; the sound keeps going.

### Battery saver

Encoding video is the hardest work a phone does in a call, and it turns into heat. The **Battery saver** button (`battery_saver`) in the call controls makes the video you *send* lighter, on any device:

|           | Normal (default)       | Battery saver      |
|-----------|------------------------|--------------------|
| Camera    | 1280×720, its own fps  | 640×360, 20 fps    |
| Sending   | no cap                 | 600 kbps, 20 fps   |

Both change **live, without a new offer/answer**: the open camera is re-tuned with `track.applyConstraints()` (never reopened, so it never switches cameras), and the encoder is capped with `RTCRtpSender.setParameters()`. The cap belongs to the sender, so it also holds after a camera flip and while sharing the screen, and on a camera that ignores the new constraints. The choice is saved in `localStorage` and applies from the start of the next call. Values: `core/utils/video-quality.util.ts`.

It lightens what *your* device encodes; the video you receive is unchanged.

### Video call on your phone

**Why HTTPS?** Browsers only allow the camera and microphone on a *secure context*: an `https://` page, or `http://localhost`. On the phone, `localhost` is the phone itself, so it must use your PC's LAN address (`192.168.x.x`). Over plain `http://`, that address is not secure, and `navigator.mediaDevices` doesn't even exist. The app's permission card says "A secure connection is required".

1. Run `npm run dev:https`. It starts the signaling server and `ng serve --ssl --host 0.0.0.0`, and first prints the addresses your phone can use:
   ```
   📱 Open on your phone (same Wi-Fi), then accept the certificate warning:
      https://192.168.1.42:4200/call   (Wi-Fi)
   ```
2. If Windows Defender Firewall asks about **Node.js**, allow **Private networks**. If you dismissed the prompt, open *Windows Security → Firewall & network protection → Allow an app through firewall* and tick *Private* for Node.js. Make sure your Wi-Fi is set to a **Private** network profile.
3. **On the PC, open the same LAN address** (not `localhost`), so that the room link you copy also works on the phone. Accept the certificate warning, enter a name, and click **New call** → **Copy link**.
4. Send the link to your phone (a chat app, email, or a QR code generator). Open it and accept the warning:
   - Android Chrome: *Advanced* → *Proceed*
   - iOS Safari: *Show Details* → *visit this website*

   Then enter a name and join.

**About the certificate.** The Angular dev server generates a **self-signed** certificate. The connection is still encrypted. The warning only means no trusted authority vouches for the certificate. It may be regenerated when the dev server restarts, so you may have to accept it again.

**Why the proxy matters here.** An HTTPS page may not open plain `ws://` connections (mixed content). Because `/socket.io` goes through the same `https://<PC>:4200` origin, the phone uses `wss://` with the certificate it has already accepted. The signaling server itself stays plain HTTP on `localhost:3001`.

**The screen stays on.** A sleeping phone pauses its camera. While you're in a room, the app holds a *Screen Wake Lock* and requests it again whenever you come back to the tab.

**Troubleshooting**

| Symptom | Likely cause and fix |
|---|---|
| The phone can't load the page | Firewall (step 2), wrong IP (use the one printed for your Wi-Fi adapter), or the phone is on a *guest* Wi-Fi with "client isolation", which blocks device-to-device traffic |
| "A secure connection is required" | You opened `http://`. Use `https://`. |
| Stuck at "Connecting…" | ICE found no path. Chrome hides LAN addresses behind random `*.local` (mDNS) names, and some networks don't resolve them. Check `chrome://webrtc-internals`. A TURN server fixes strict networks (see "STUN, TURN and the debug panel"). |
| Black remote video | The remote `<video>` gets its stream in `pc.ontrack`: check the console for `🎥 [pc] remote video track arrived`. Phones need `playsinline` (and autoplay needs `muted`, or a click, for sound): the app shows **Click to start audio** when the browser blocks autoplay. If the other side turned the camera off, you see their initial instead. |
| No sound on the phone | Tap **Click to start audio**, and check the silent switch and media volume. |
| One-way audio | One side is muted (look for the `mic_off` icon by their name), their microphone is blocked or in use by another app, or a firewall lets media through in one direction only, which a TURN server fixes. `chrome://webrtc-internals` shows whether audio bytes are arriving (`inbound-rtp`). |
| Echo or howling | The app already asks for `echoCancellation: true` (and `noiseSuppression`), but two devices in the same room still hear each other's speakers. Use headphones on one side, or keep the devices apart. |
| Frozen picture after locking the phone | Unlock it: the browser may pause the camera while the page is hidden. |

### Deploying

**The default: one service.** The Node server serves the built web app *and* `/socket.io`, so the whole app is one deploy on one origin: no CORS, and `signalingUrl` stays unset.

- `npm run build:all` builds the Angular app into `dist/camera-app/browser/`, then the server into `server/dist/`.
- `npm run start:prod` starts it on `$PORT` (3001 if unset). When `dist/camera-app/browser/` exists, the server serves it (`server/src/static.ts`):
  - a path without a file extension (`/room/abc-defg-hij`) gets `index.html`, so room links work;
  - a missing file *with* an extension is a 404;
  - hashed bundles (`main-XXXXXXXX.js`) are cached for a year, and everything else is `no-cache`, so the service worker notices every deploy.
- `/healthz` answers `ok`, for the host's health check.
- `STATIC_DIR` points it at another folder; `SERVE_STATIC=false` turns it off.

**On Render:** *New → Blueprint*, choose this repo, and Render reads [`render.yaml`](render.yaml): build `npm ci && npm run build:all`, start `npm run start:prod`, branch `master`, free plan. Node comes from `.node-version`. After that, **every push to `master` redeploys**. Then reload the app twice (the service worker shows the old version on the first load). On the free plan the service sleeps when idle, so the first visit after a quiet spell takes 30–50 seconds.

**Switching to two services later** (static host + separate server) needs no code change: it's the setup below.

#### Two services (alternative)

- **The client** is a static site: `npm run build` → upload `dist/camera-app/browser/` to any static host with **HTTPS** (Netlify, Vercel, Cloudflare Pages, GitHub Pages…). HTTPS isn't optional: without it there is no camera.
- **The signaling server** goes to any Node host that supports WebSockets (Render, Fly.io, Railway…): `npm --prefix server run build`, then `node server/dist/index.js`. It reads `PORT`, and `CORS_ORIGIN`, a comma-separated list of the web app's origins (e.g. `https://chat.example.com`). Without `CORS_ORIGIN` the server only accepts same-origin connections, which is right for development (the proxy) and for a deploy behind one domain.
- **Point the client at it** with `signalingUrl` in `src/environments/environment.ts` (e.g. `'https://signal.example.com'`). Unset = same origin. The spec calls this file `environment.prod.ts`; in this project (as in Angular CLI since v15) `environment.ts` *is* the production file, so there is only one place to set it.
- **You need TURN in production.** Some of your users will be on networks where STUN isn't enough. Run coturn (or a hosted TURN service) and hand out **short-lived** credentials from your server, never a fixed password in the bundle (see "STUN, TURN and the debug panel").

### Security and privacy

- **Calls are encrypted.** WebRTC always encrypts media with **DTLS-SRTP** and data channels with DTLS; it can't be turned off. In a 1-to-1 call the keys are negotiated between the two browsers, so even a TURN relay only forwards packets it can't read. Extra end-to-end encryption on top (Insertable Streams / SFrame) is out of scope (spec §14): it matters once a server *decodes-and-forwards*, like an SFU.
- **The signaling server sees very little**: room IDs, display names, SDP (which includes your IP addresses as ICE candidates) and join/leave events. It keeps nothing on disk, and rooms disappear when empty.
- **Chat isn't stored** anywhere: it lives in the two browsers for the length of the call.
- **Recordings stay on your device**, and the other person always sees when you record.
- **Data from the other browser is untrusted**: every data-channel message is validated before use (`parseDataMessage()`), and the server validates every event it receives.

### What's next (not built)

- **Group calls.** With more than two people, the simplest design is a *mesh*: everyone connects to everyone. Each person then encodes and uploads their video once **per other person**: with 5 people that's 4 encoders and 4× the upload on every device, and phones and home uplinks give out at around 4 people. Real group calls use an **SFU** (Selective Forwarding Unit, for example LiveKit or mediasoup): everyone uploads once, and the server forwards each stream to the others. With **simulcast**, each sender uploads a few qualities and the SFU picks per receiver.
- **Short-lived TURN credentials** from the signaling server (the M8 exercise).
- **Accounts, call history, push notifications for incoming calls**: all deliberately out of scope (spec §14).

### Video chat decisions

1. **One app, not a new repo.** The spec describes a fresh `video-chat/` repo with `client/` and `server/`. Instead, the video chat lives inside this camera app: the repo root *is* the client, and `server/` sits next to it. The spec's `npm --prefix client …` commands become plain `npm …` at the root, and `proxy.conf.json` is at the root.
2. **Branch stays `master`.** The spec's `git init -b main` does not apply to an existing repo.
3. **`.gitignore` rules are unanchored** (`node_modules/`, `dist/`, `.angular/`, `coverage/`), so `server/node_modules` and `server/dist` are ignored too. `.env*`, `*.pem` and `*.key` are ignored as well.
4. **Server TypeScript is pinned to `~6.0`**, the version the Angular client uses, instead of the brand-new 7.x line. Its `tsconfig.json` is hand-written and short, instead of the `tsc --init` boilerplate.
5. **`--passWithNoTests`** was used on the server's test script during milestone 0 only. It was removed once the milestone 1 tests existed.
6. **Routes and reuse.**
   - The call lobby is at `/call` (a **Call** nav link) and rooms are at `/room/:id`. `/` still redirects to `/camera`, so the camera stays the home page.
   - The call `MediaService` reuses `mapCameraError` and the `CameraError` type from `CameraService`. It isn't called `MediaError`, because that name is already a built-in browser type.
   - Call snapshots and recordings (milestone 9) will reuse the existing `MediaStorageService` and gallery.
7. **Extra `server/src/signaling.ts`.** The spec lists only `index.ts`, `rooms.ts` and `events.ts`. The Socket.IO wiring sits in its own file so tests can start a fresh server on a random port (`listen(0)`) without running `index.ts`.
8. **Who makes the offer.** The rule is "whoever receives `peer-joined` creates the offer", not "whoever got `isInitiator: true`". If A leaves and C arrives while B is still waiting, B is now the one waiting, so B offers. This makes rejoining with the same link work without special cases.
9. **Joining again or switching rooms.** A socket that sends `join` for the room it's already in just gets `joined` again; nothing is counted twice and the peer is not notified. A socket that joins a different room leaves the old one first, which sends `peer-left` there.
10. **`npm --prefix server run try-room`** (`server/scripts/try-room.cjs`) is a small manual-test script. It isn't in the spec. Its job is to let you watch the room rules from a terminal before the Angular client can connect (milestone 3).
11. **Shared `LocalPreviewComponent`** (`src/app/shared/local-preview/`). It holds the video, the camera-off placeholder, and the mic and camera toggles. The lobby and the room both use it. The permission card moved to `src/app/shared/` for the same reason.
12. **The lobby's stream is handed to the room.** A root-level `MediaService` holds the stream, so it survives the route change. The lobby calls `stopAll()` on destroy unless it is navigating to a room.
13. **`flip()` and `startScreenShare()` arrive in milestone 6** together with `replaceTrack`. Until then, `MediaService` only covers start, mute, camera off, and stop.
14. **Room codes accept a pasted link.** `parseRoomCode()` takes `abc-defg-hij` or `https://…/room/abc-defg-hij`, trims it, and lowercases it. Codes are generated with `crypto.getRandomValues`, in the `xxx-xxxx-xxx` format.
15. **The socket comes from an injection token** (`SOCKET_FACTORY`). Angular's Vitest builder bundles the test files, which makes module mocking (`vi.mock('socket.io-client')`) unreliable. A token lets tests pass in a fake socket instead. `RTCPeerConnection` is replaced in tests with `vi.stubGlobal`.
16. **Re-join after a reconnect.** After Socket.IO reconnects, the server sees a new socket that is in no room. `SignalingService` sends `join` again on every `connect` while you are in a room. The other person gets `peer-left` followed by `peer-joined`, and a fresh connection is negotiated. `join` is only sent while connected, so Socket.IO's offline buffer can't send it twice.
17. **Signals are processed one at a time.** `PeerConnectionService` chains every negotiation step (offer, answer, candidate) on a single promise. A candidate therefore can't be applied while the offer is still being set.
18. **The data channel is created in milestone 3.** The offerer creates the `chat` channel before `createOffer()`, as spec 7.2 describes, so the offer includes it. Chat itself is built in milestone 7.
19. **ICE restart.** When `iceConnectionState` becomes `failed`, only the side that made the offer calls `restartIce()` and sends a new offer, and only once per connection. If both sides re-offered at the same time, their offers would collide ("glare").
20. **The peer-left delay is 3 seconds.** "The other person left" shows for 3 s, then the state returns to `waiting` on the same link.
21. **Nameless visitors go to the lobby first.** In milestone 3 they joined as "Guest". Since milestone 4, opening a room link with no stored name redirects to `/call?code=<id>`. The lobby pre-fills the code from the query param, which reaches the component through `withComponentInputBinding()`.
22. **The STUN server is hard-coded** in `RTC_CONFIG` for now. `environment.ts` with optional TURN comes later (spec section 9).
23. **Autoplay fallback.** The remote video isn't muted, so the other person can be heard. Browsers may block autoplay with sound when a room link is opened directly, before any click on the page. When that happens, a **Click to start audio** button appears.
24. **Hang up goes back to the lobby, not to `/`.** The spec says hanging up returns to the lobby at `/`. In this app the lobby is `/call`, and hang-up adds `?code=<id>` so you can rejoin with one click.
25. **The controls show only working features.** Flip and screen share (milestone 6), chat (7), and snapshot and record (9) get their buttons in the milestone that builds them. There are no disabled placeholders.
26. **The red hang-up button uses tokens, not `color="warn"`.** Material 3 buttons no longer support `color="warn"`, so the button sets the `--mat-fab-*` tokens to the `error` colors.
27. **What counts as "desktop" for auto-hiding.** Controls auto-hide only when the CDK `Breakpoints.Handset` query doesn't match. Activity means `mousemove`, `touchstart`, `keydown` or `focusin` anywhere in the room.
28. **The name pill stays.** It was going to be replaced by the status chip in milestone 8. Since milestone 7 it also carries the other person's mute icon, so it stays top left, and the status chip sits top right.
29. **`scripts/lan-urls.mjs` prints the phone URL.** Before `dev:https` starts, it lists the PC's non-internal IPv4 addresses. Virtual adapters a phone can't reach (WSL, Hyper-V, VirtualBox, Docker…) are skipped, so you don't have to look the address up with `ipconfig`.
30. **The screen stays awake in a room.** This isn't in the spec. Without it, a phone that sleeps after about 30 s pauses its camera and breaks the phone test. `WakeLockService` uses the Screen Wake Lock API. Browsers without the API keep their normal behaviour.
31. **No custom certificate.** `ng serve --ssl` generates its own self-signed certificate. We don't commit or generate certificate files (`*.pem` / `*.key` are git-ignored anyway).
32. **Flip stops the old camera before opening the new one.** The spec stops it after the new one is opened, but most phones can't open both cameras at once. If opening the other camera fails, the previous one is reopened.
33. **Flip is offered only on phones and tablets with two cameras.** The spec says "mobile only". Desktop webcams don't report front or back, so `facingMode` can't choose between them. The two-camera check is extra: it hides the button on single-camera devices.
34. **A new `MediaStream` after flipping.** Setting the `localStream` signal to the same, mutated stream object wouldn't notify anyone, so the preview gets a fresh stream: the same mic plus the new camera.
35. **The camera stays open while sharing the screen.** Switching back is instant and needs no permission prompt. The cost is that the camera light stays on.
36. **`contentHint = 'detail'` for the screen:** sharp text matters more than smooth motion.
37. **A new connection while sharing sends the screen.** `CallService.createPeer()` replaces the camera with the screen right after `create()`. `replaceTrack` works before negotiation too.
38. **Share is desktop only, and hidden where `getDisplayMedia` is missing** (phones, most tablets). This follows the spec.
39. **A shared screen is shown whole.** On a phone the remote video uses `object-fit: cover`, which would crop a shared screen. Since milestone 7, the `state` message says when the other person is sharing, and the remote video switches to `contain`.
40. **Chat messages carry `type: 'chat'`.** The spec's `{ id, from, text, sentAt }` gets a `type` so chat and `state` can share one channel.
41. **`state` has an extra `screen` flag** (decision 39).
42. **Phone chat uses the same sidenav, full width,** instead of the spec's bottom sheet. It's one component and one open/close state, and it avoids bottom-sheet trouble with the iOS on-screen keyboard. It looks the same.
43. **A new channel clears the chat.** A new channel means a new call, possibly with someone else. A dropped and recovered connection (ICE restart) keeps the same channel, and so keeps the conversation.
44. **The chat button appears once the channel is open.** Waiting alone, there's nobody to chat with.
45. **TURN config lives in a git-ignored file.** Spec §9 puts `turn` in `environment.ts`, and §0 forbids committing TURN credentials. So the committed `environment.ts` keeps `turn: undefined`, and real values go in `environment.turn.ts` (git-ignored), swapped in by a `turn` build configuration. `environment.turn.example.ts` shows the shape with placeholder values.
46. **The TURN server is an injection token** (`TURN_CONFIG`), so tests can provide one without touching environment files.
47. **Force relay works mid-call** (`setConfiguration` + `restartIce` + a new offer from whoever flipped it) and is remembered for the next call. It's refused without TURN: relay-only with no TURN server means no candidates at all.
48. **The status chip is a `button` styled as a chip.** A plain `mat-chip` isn't keyboard-interactive. The details are a `mat-card` dropdown that closes with Esc.
49. **Stats are polled only while `connected`.** Polling stops on reconnecting and on hang-up. Bitrates are deltas between samples, and a counter that goes backwards (a new connection) shows 0, never a negative number.
50. **The "Path" uses both candidate types.** Your side alone can say `host` while the other side is `srflx`, and that's still a direct path through a router, not the same LAN.
51. **Call captures reuse the camera's storage.** Snapshots and recordings are ordinary `photo` / `video` items in the same IndexedDB store, so the existing gallery (grid, viewer, download, share, delete) needed no changes.
52. **One MIME list.** Spec §7.6 lists vp9 → webm → mp4. The camera's `pickSupportedVideoMimeType()` also tries `vp8,opus` before plain webm; that's a harmless superset, so both features share it.
53. **The recorder owns hidden `<video>` elements** instead of borrowing the room's. It follows the current streams through an effect, works without the room's DOM, and is tested with fakes.
54. **The recording canvas never changes size** (see above), and the local inset is drawn unmirrored and left out when your camera is off.
55. **"Being recorded" is a field of the `state` message**, not a separate event. Full state, every time: a missed message can't hide a recording. A missing field (an older app) means `false`; anything that isn't a boolean is rejected.
56. **Recordings are saved on every way out**: stop, hang up, the other person leaving, leaving the page. The snackbar service is app-wide, so "Recording saved" still shows after the room is gone.
57. **One environment file for the signaling URL.** `signalingUrl` lives in `environment.ts` (the production file in modern Angular), not a separate `environment.prod.ts` (spec §12): one place to set it. Unset means same origin, so development keeps using the proxy.
58. **CORS is opt-in on the server** (`CORS_ORIGIN`). By default the server answers no cross-origin requests at all: a random website can't open signaling connections from its visitors' browsers.

## 9. Acceptance check (spec §13)

Checked at `milestone-10`. "Automated" means a test that runs with `npm test -- --watch=false` or `npm --prefix server test`; "manual" means it needs real browsers and devices, with the steps to try.

| Criterion | How it's verified | Result |
|---|---|---|
| `npm run dev` starts server + client; two tabs complete a call | Manual: `npm run dev`, two tabs on `/call`. Offer/answer/ICE flow covered by `peer-connection.service.spec.ts` and `call.service.spec.ts` | ✅ automated parts; manual by you |
| PC ↔ phone call over HTTPS on the same Wi-Fi | Manual: `npm run dev:https` ("Video call on your phone"). Needs the Wi-Fi set to *Private* and Node allowed through the firewall | Manual |
| A third participant gets "Room is full" | Automated: `server/test/signaling.test.ts` (real server, three clients), `room.component.spec.ts` (the card) | ✅ |
| Mute, camera off, flip, screen share without dropping the call; remote mute indicator | Automated: `media.service.spec.ts` (`track.enabled`, `replaceTrack`, no renegotiation), `chat.service.spec.ts` (state message), `room.component.spec.ts` (`mic_off`) | ✅ |
| Chat both ways with an unread badge | Automated: `chat.service.spec.ts`, `chat-panel.component.spec.ts`, `call-controls.component.spec.ts` (badge + label) | ✅ |
| Hang up / closed tab / lost network → "left", rejoin with the same link | Automated: server `peer-left` on `leave` and on disconnect; `call.service.spec.ts` (`peer-left → waiting`, new pc on rejoin, `pagehide` sends leave) | ✅ |
| Status chip and debug stats update live | Automated: `rtc-stats.util.spec.ts`, `peer-connection.service.spec.ts` (polls every 2 s while connected), `connection-status.component.spec.ts` | ✅ |
| Snapshot + recording saved to IndexedDB, in the gallery after reload, other side notified | Automated: `recorder.service.spec.ts`, `media-storage.service.spec.ts` (`fake-indexeddb`), `data-message.util.spec.ts` + `chat.service.spec.ts` (`recording` flag), `room.component.spec.ts` (notice) | ✅ |
| No WebRTC wrapper libraries | `package.json`, `server/package.json` and both lockfiles contain no PeerJS, simple-peer, LiveKit, mediasoup, Twilio, Agora or Janus; `new RTCPeerConnection` in `peer-connection.service.ts` | ✅ |
| All server and client tests pass; `ng build` succeeds | 253 client tests, 39 server tests; client and server builds clean | ✅ |
| Camera and mic turn off after hang-up | Automated: `call.service.spec.ts` (hang-up stops media), `media.service.spec.ts` (`stopAll()` stops every track, including the screen, and late streams) | ✅ (check the browser's camera indicator by hand) |
| No object URL leaks; all tracks stopped on leave | Every `createObjectURL` has a `revokeObjectURL` (`ThumbnailService` in `finally`, the viewer in `onCleanup`); grid thumbnails are data URLs. Leaving the room hangs up (`room.component.spec.ts`), the recorder stops its own canvas/audio tracks (`recorder.service.spec.ts`) | ✅ |
| Small Conventional Commits per milestone, tags `milestone-0` … `milestone-10`, clean `git status`, no secrets or build output | Every commit since `milestone-0` matches `type(mN): …`; `git ls-files` contains no `dist/`, `.angular/`, `node_modules/`, `.env`, keys or `environment.turn.ts` (all git-ignored) | ✅ |
