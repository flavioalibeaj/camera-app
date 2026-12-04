# Camera App — Build Spec for AI Assistant

> **Instructions to the AI:** Build the complete Angular application described below. Follow the steps in order, create every file listed, and do not skip tests or the README. When a decision is not covered here, pick the simplest option that fits Angular and Material best practices, and note it in the README under "Decisions".

---

## 1. Goal

An installable Angular PWA that lets the user:

1. Take **photos** and record **videos** with the device camera (front/rear).
2. Save them **locally on the device** (IndexedDB), with no server or backend.
3. Browse, view, download, share, and delete saved media in a gallery.

The UI is built entirely with **Angular Material (Material 3)**, mobile-first.

---

## 2. Tech Stack

| Concern        | Choice                                                        |
| -------------- | ------------------------------------------------------------- |
| Framework      | Angular (latest stable), **standalone components only**       |
| Language       | TypeScript, `strict: true`                                    |
| State          | Angular **signals** (`signal`, `computed`, `effect`)          |
| UI             | `@angular/material` + `@angular/cdk` (Material 3 theme)       |
| Icons          | Material Symbols (Outlined)                                   |
| Storage        | IndexedDB via `idb`                                           |
| IDs            | `crypto.randomUUID()` (fallback: `uuid` package)              |
| PWA            | `@angular/pwa` (service worker + manifest)                    |
| Styling        | SCSS                                                          |
| Testing        | Angular default test runner + `fake-indexeddb` + Material component harnesses |

---

## 3. Setup Commands

Run these exactly, in order:

```bash
npx @angular/cli@latest new camera-app --routing --style=scss --ssr=false
cd camera-app
npx ng add @angular/material      # choose: custom theme, typography yes, animations enabled
npx ng add @angular/pwa
npm install idb uuid
npm install -D fake-indexeddb
```

Add Material Symbols in `src/index.html`:

```html
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@24,400,0,0" />
```

Configure `MatIconRegistry` to use the `material-symbols-outlined` font set by default (in `app.config.ts` via `provideAppInitializer` or in `ShellComponent` constructor).

---

## 4. Project Structure

Create exactly this structure under `src/app/`:

```
src/app/
├── app.config.ts
├── app.routes.ts
├── app.component.ts                 # hosts <app-shell>
├── core/
│   ├── models/
│   │   └── media-item.model.ts
│   ├── services/
│   │   ├── camera.service.ts
│   │   ├── camera.service.spec.ts
│   │   ├── media-storage.service.ts
│   │   ├── media-storage.service.spec.ts
│   │   ├── thumbnail.service.ts
│   │   └── theme.service.ts
│   └── utils/
│       ├── mime.util.ts              # pickSupportedVideoMimeType()
│       └── format.util.ts            # formatBytes(), formatDuration()
├── layout/
│   └── shell/
│       ├── shell.component.ts
│       ├── shell.component.html
│       └── shell.component.scss
├── features/
│   ├── camera/
│   │   ├── camera.component.ts
│   │   ├── camera.component.html
│   │   ├── camera.component.scss
│   │   ├── camera.component.spec.ts
│   │   └── permission-card/
│   │       └── permission-card.component.ts
│   └── gallery/
│       ├── gallery.component.ts
│       ├── gallery.component.html
│       ├── gallery.component.scss
│       ├── gallery.component.spec.ts
│       └── media-viewer-dialog/
│           └── media-viewer-dialog.component.ts
└── shared/
    ├── confirm-dialog/
    │   └── confirm-dialog.component.ts
    └── pipes/
        ├── bytes.pipe.ts
        └── duration.pipe.ts
```

---

## 5. Data Model

`core/models/media-item.model.ts`:

```ts
export type MediaType = 'photo' | 'video';

export interface MediaItem {
  id: string;            // uuid
  type: MediaType;
  mimeType: string;      // e.g. image/jpeg, video/webm, video/mp4
  blob: Blob;
  thumbnail: string;     // small JPEG data URL (max 320px on longest side)
  size: number;          // bytes
  width?: number;
  height?: number;
  duration?: number;     // seconds, videos only
  createdAt: number;     // Date.now()
}
```

---

## 6. Services

### 6.1 `MediaStorageService` (`providedIn: 'root'`)

- DB name: `camera-app-db`, version `1`, object store `media` with keyPath `id` and index `by-createdAt` on `createdAt`.
- Use `openDB` from `idb` with a typed `DBSchema`.
- Public API (all `async`):

| Method                                   | Behavior                                                         |
| ---------------------------------------- | ---------------------------------------------------------------- |
| `save(blob, type, meta?)`                | Generates thumbnail + id, stores item, returns `MediaItem`       |
| `getAll(filter?: MediaType)`             | Returns items sorted **newest first**                            |
| `getById(id)`                            | Returns item or `undefined`                                      |
| `delete(id)`                             | Removes item                                                     |
| `deleteMany(ids)`                        | Removes items in one transaction                                 |
| `clearAll()`                             | Clears store                                                     |
| `getUsage()`                             | Returns `{ usage, quota, percent }` from `navigator.storage.estimate()` |
| `requestPersistence()`                   | Calls `navigator.storage.persist()` once (first save)            |

- Expose a signal `items = signal<MediaItem[]>([])` and `refresh()`, so the gallery reacts to changes.
- Expose `usage = signal<{usage:number; quota:number; percent:number} | null>(null)`, updated after every save/delete.

### 6.2 `CameraService` (`providedIn: 'root'`)

- Signals: `stream`, `facingMode: 'user' | 'environment'`, `resolution: '720p' | '1080p'`, `isRecording`, `recordingSeconds`, `error: CameraError | null`, `permission: 'prompt' | 'granted' | 'denied' | 'unsupported'`.
- `start()`: calls `getUserMedia({ video: { facingMode, width, height }, audio: true })`. If audio fails, retry video-only.
- `stop()`: stops **all** tracks and clears the stream.
- `flip()`: toggles `facingMode`, calls `stop()` then `start()`.
- `capturePhoto(videoEl: HTMLVideoElement): Promise<Blob>`: draws the frame onto a canvas at the native video resolution and exports `image/jpeg` at quality `0.9`. Un-mirror the image if the preview is mirrored.
- `startRecording()`: uses `MediaRecorder` with the `pickSupportedVideoMimeType()` result. Collects chunks (`timeslice` 1000ms) and runs a 1s interval for `recordingSeconds`.
- `stopRecording(): Promise<{ blob: Blob; duration: number; mimeType: string }>`.
- Map errors to a `CameraError` union:
  - `NotAllowedError` → `'permission-denied'`
  - `NotFoundError` / `OverconstrainedError` → `'no-camera'`
  - missing `navigator.mediaDevices` → `'unsupported'`
  - not a secure context → `'insecure-context'`
  - anything else → `'unknown'`
- Query `navigator.permissions.query({ name: 'camera' })` where supported to initialize `permission`.

`mime.util.ts` → `pickSupportedVideoMimeType()` returns the first type supported by `MediaRecorder.isTypeSupported` from:
`video/webm;codecs=vp9,opus`, `video/webm;codecs=vp8,opus`, `video/webm`, `video/mp4`.

### 6.3 `ThumbnailService`

- `fromImage(blob)`: loads the image into a canvas and returns a JPEG data URL at most 320px on its longest side.
- `fromVideo(blob)`: loads the blob in a hidden `<video muted playsinline>`, seeks to `min(0.1, duration/2)`, draws the frame, and returns `{ thumbnail, duration, width, height }`. Handle the WebM `duration === Infinity` quirk: seek to a large number, wait for `durationchange`, then reset.
- Revoke every object URL it creates.

### 6.4 `ThemeService`

- Signal `mode: 'light' | 'dark' | 'system'`, persisted in `localStorage` (wrap access in try/catch).
- Applies the `dark-theme` class to `<html>` (or sets `color-scheme`) and follows `prefers-color-scheme` when set to `system`.

---

## 7. Routing

`app.routes.ts`. Use lazy `loadComponent` for each route:

```ts
[
  { path: '', pathMatch: 'full', redirectTo: 'camera' },
  { path: 'camera', loadComponent: () => import('./features/camera/camera.component').then(m => m.CameraComponent), title: 'Camera' },
  { path: 'gallery', loadComponent: () => import('./features/gallery/gallery.component').then(m => m.GalleryComponent), title: 'Gallery' },
  { path: '**', redirectTo: 'camera' },
]
```

`app.config.ts` provides: `provideRouter(routes, withComponentInputBinding())`, `provideAnimationsAsync()`, `provideServiceWorker(...)`, `provideZonelessChangeDetection()` (if supported by the installed Angular version, otherwise default).

---

## 8. UI Specification (Angular Material)

### 8.1 Theme
- Material 3 theme in `styles.scss` using `mat.theme()` with a custom primary palette (`mat.$azure-palette`) and tertiary palette (`mat.$rose-palette`).
- Dark theme under the `.dark-theme` class. Use `color-scheme: light dark` and system-level tokens (`var(--mat-sys-*)`) for custom styles.

### 8.2 Shell (`ShellComponent`)
- `mat-toolbar` contains:
  - the app title "Camera"
  - a storage `mat-progress-bar` (thin, shown when usage is known) with a `matTooltip` such as "12.3 MB of 2 GB used"
  - a theme toggle `mat-icon-button` (`light_mode` / `dark_mode`)
- Use `BreakpointObserver` (`Breakpoints.Handset`):
  - **Handset:** bottom nav bar with two `mat-icon-button`s (`photo_camera`, `photo_library`), using `routerLinkActive` styling and a label below each icon.
  - **Desktop/tablet:** `mat-sidenav` (mode `side`, opened) with a `mat-nav-list` containing the same two links.
- `<router-outlet>` fills the remaining height (`100dvh` layout, no page scroll on the camera route).

### 8.3 Camera screen (`CameraComponent`)
- Full-bleed `<video autoplay playsinline muted>` preview, `object-fit: cover`, mirrored (`scaleX(-1)`) only for `user` facing mode.
- If permission is not granted or there is an error, show `PermissionCardComponent` instead of the preview:
  - a `mat-card` with an icon, a title, an explanation, and a "Grant access" `mat-flat-button`
  - for `permission-denied`, show recovery instructions (browser site settings)
  - for `insecure-context`, explain that HTTPS or localhost is required
- Controls overlay at the bottom:
  - `mat-button-toggle-group` with Photo and Video modes
  - a large round shutter `mat-fab` in the center:
    - Photo mode: `photo_camera` icon
    - Video mode: `fiber_manual_record`, which changes to `stop` (red, with a pulse animation) while recording
  - a `mat-mini-fab` on the left showing the last capture's thumbnail, linking to `/gallery`
  - a `mat-mini-fab` on the right to flip the camera (`cameraswitch`)
- Top-right `mat-icon-button` (`settings`) opens a `mat-menu` with a resolution `mat-radio-group` (720p / 1080p). Changing it restarts the stream.
- While recording, show a `mat-chip` timer (`● 00:12`) at the top center.
- Briefly flash a white overlay when a photo is taken.
- After saving, show `MatSnackBar` "Photo saved" or "Video saved" with a "View" action that navigates to the gallery.
- Show a `mat-progress-spinner` overlay while saving.
- Lifecycle:
  - `start()` on init
  - `stop()` on destroy
  - stop when the page is hidden (`visibilitychange`) and restart when it is visible again
  - if recording when hidden, finish and save the recording
- Keyboard: Space = shutter, `F` = flip.

### 8.4 Gallery screen (`GalleryComponent`)
- Header row:
  - `mat-chip-listbox` filters (All / Photos / Videos) with counts
  - a "Select" toggle `mat-button`
- Grid: CSS grid with `repeat(auto-fill, minmax(140px, 1fr))` and square `mat-card` tiles showing the thumbnail with `loading="lazy"`.
  - Video tiles show a `play_circle` icon overlay and a duration badge.
  - Each tile shows a relative date in a tooltip.
- Selection mode:
  - a `mat-checkbox` on each tile
  - a toolbar showing "N selected" and a Delete button
  - delete asks for confirmation in `ConfirmDialogComponent`
- Empty state: a centered icon, the text "No photos or videos yet", and an "Open camera" `mat-flat-button`.
- Clicking a tile (outside selection mode) opens `MediaViewerDialogComponent`.
- Deleting shows `MatSnackBar` "Deleted" with an **Undo** action that re-saves the item from memory within 5s.

### 8.5 Viewer (`MediaViewerDialogComponent`)
- Full-screen `MatDialog` (`maxWidth: '100vw'`, `height: '100%'`, `panelClass: 'fullscreen-dialog'`).
- Shows `<img>` or `<video controls playsinline>` from an object URL that is revoked on close.
- Top bar with these `mat-icon-button`s (each has an `aria-label` and a `matTooltip`):
  - `close`
  - `download`: anchor with the `download` attribute and the filename `IMG_YYYYMMDD_HHmmss.jpg` / `VID_....webm|mp4`
  - `share`: `navigator.share({ files: [file] })`, only shown when `navigator.canShare?.({ files })` returns true
  - `delete`: asks for confirmation, then closes the dialog
- Left/right arrows and swipe to move to the previous/next item. Keyboard: `←`, `→`, `Esc`.
- Footer shows the date, size (`bytes` pipe), resolution, and duration.

### 8.6 Accessibility
- Every icon-only button has an `aria-label` and a `matTooltip`.
- Touch targets are at least 48px.
- Focus is visible.
- Screen readers hear when recording starts and stops (`LiveAnnouncer`).
- Respect `prefers-reduced-motion` and disable the pulse and flash animations when it is set.

---

## 9. Performance & Memory Rules

- **Always** revoke object URLs (`URL.revokeObjectURL`) when they are no longer displayed.
- The gallery grid uses **thumbnails only**. Never load full blobs into the grid.
- Stop camera tracks whenever the camera route is left.
- Use `ChangeDetectionStrategy.OnPush` on all components.
- Use the `@for` control flow with `track item.id`.

---

## 10. Tests

### `media-storage.service.spec.ts`
- `import 'fake-indexeddb/auto';` at the top.
- Mock `ThumbnailService` to return a fixed data URL.
- Cover:
  - `save` stores and returns an item with the correct type, size, and id
  - `getAll` returns items newest first and respects the filter
  - `delete` and `deleteMany` remove items
  - `clearAll` empties the store
  - the `items` signal updates after save and delete

### `camera.service.spec.ts`
- Mock `navigator.mediaDevices.getUserMedia` and `MediaRecorder`.
- Cover:
  - error mapping (`NotAllowedError` → `'permission-denied'` etc.)
  - `stop()` stops all tracks
  - `flip()` toggles `facingMode`

### `camera.component.spec.ts`
- Use `MatButtonToggleHarness` to switch to Video mode, and assert that the shutter icon changes.
- With `permission = 'denied'`, assert that the permission card renders.

### `gallery.component.spec.ts`
- With an empty store, the empty state renders.
- With items, the tiles render.
- Clicking a tile opens the dialog (use `MatDialogHarness`).
- The filter chips filter the list.

All tests must pass with `npx ng test --watch=false`.

---

## 11. README.md

Must include:
1. Feature list and screenshots placeholder.
2. Setup: `npm install`, `npx ng serve`, open `http://localhost:4200`.
3. **Phone testing:** `npx ng serve --ssl --host 0.0.0.0`, then open `https://<PC-LAN-IP>:4200` on the phone and accept the certificate warning. Explain that the camera requires HTTPS or localhost.
4. Production build: `npx ng build`, then serve `dist/camera-app/browser` over HTTPS (for example `npx http-server -S`).
5. Browser notes:
   - Safari/iOS records **MP4**, not WebM.
   - iOS may evict IndexedDB data unless the app is installed to the home screen.
   - `navigator.share` with files is mobile-only on most browsers.
6. Storage notes: data lives only in this browser on this device. Clearing site data deletes it.
7. "Decisions" section for any choices made beyond this spec.

---

## 12. Acceptance Criteria (verify all before finishing)

- [ ] `npx ng build` succeeds with **no errors and no warnings** about budgets exceeding errors.
- [ ] `npx ng test --watch=false` passes.
- [ ] The app opens on `/camera`, asks for permission, and shows a live preview.
- [ ] Photo capture saves to IndexedDB and appears in the gallery after a reload.
- [ ] Video recording with audio saves, plays back in the viewer, and shows the correct duration.
- [ ] Front and rear flip works on a phone. On desktop with one camera it fails gracefully with a snackbar.
- [ ] Download, share (where supported), delete, bulk delete, and undo all work.
- [ ] Light and dark themes both look correct. The layout works at 360px width with no horizontal scroll.
- [ ] Denied permission and insecure context show the correct card.
- [ ] The app is installable as a PWA, and the gallery works offline.
- [ ] No object URL leaks: the viewer and camera revoke URLs on destroy.

---

## 13. Out of Scope

- Cloud sync, accounts, or any backend.
- Photo/video editing or filters.
- Native Capacitor/Cordova build. Optional future work: swap `MediaStorageService` for `@capacitor/filesystem` behind the same interface.
