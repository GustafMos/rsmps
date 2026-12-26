# Live wallpaper

One RSMPS project runs behind the desktop icons. Windows first. Mac and Android come later and reuse everything except the native part.

## Parts

1. **Editor** (File > Set as wallpaper, Windows desktop app only). Packs the open project with `packGame` (src/io/web-game.ts) plus only the
   media it uses, and hands the files to the main process, one request per file.
2. **Player page** `wallpaper.html` + `src/wallpaper/main.ts`. The game runtime (`src/play/runtime.ts`), without start screen or controls.
   No editor. This is the part every platform shares: it needs `game.json`, `media/` and a WebGPU browser view, nothing else.
3. **Wallpaper process** `desktop/wallpaper.mjs`: the same RSMPS.exe started with `--wallpaper`. It is separate from the editor, so closing or
   crashing the editor leaves the wallpaper running. It owns the window, the tray icon and the pausing.
4. **Native helper** (per platform). Windows: `desktop/native/wallpaper/rsmps-wallpaper.cpp`. Places the window behind the icons and says when
   something covers it.

## Files on disk

`<userData>/wallpaper/`
- `slots/<id>/game.json`, `slots/<id>/media/...`: a packed wallpaper. A new one is written beside the old one, then `current.json` is switched
  (write to a temporary file, rename), then older slots are deleted.
- `current.json`: `{ "slot": "<id>", "title": "..." }`
- `state.json`: written by the wallpaper process: `{ pid, state: "starting"|"playing"|"paused"|"error"|"stopped", reason, message, desktop, at }`.
  `reason` when paused: `user`, `fullscreen`, `maximized`, `locked`.
- `profile/`: the Chromium profile of the wallpaper process (its own `userData`, so it has its own single instance lock).

## Editor to main process (`app://rsmps/__rsmps/wallpaper...`)

- `GET wallpaper` -> `{ available, running, title, state, reason, message }`. `available` is true on Windows when the helper exists.
- `POST wallpaper/begin {title}` -> `{ id }`
- `POST wallpaper/file?id=&path=` (raw body, streamed to disk) -> `{ ok }`. Allowed paths: `game.json`, `media/<name>.<ext>`, `media/<name>/<00001>.<ext>`.
- `POST wallpaper/commit {id}` -> switches `current.json`, starts `RSMPS.exe --wallpaper` (a running one reloads) -> `{ ok }`
- `POST wallpaper/stop` -> `RSMPS.exe --wallpaper --stop`

Stopping (tray or editor) also switches "Start with Windows" off. The installer and uninstaller run `--wallpaper --stop --keep-autostart`
before they replace or remove files, which leaves that switch as it was.

Checks: `node desktop/scripts/smoke-wallpaper.mjs` (after `npx vite build`; `--screenshot=<path>` on Windows).

## Helper protocol (Windows)

`rsmps-wallpaper.exe attach <hwnd>`: hwnd in decimal. Attaches the window to the primary monitor and stays running. One line per event on stdout:

- `attached raised` / `attached classic`
- `cover none` / `cover maximized` / `cover fullscreen`: sent once after attaching, then on change.
- `lost`: the desktop window went away (Explorer restarted) or the window did. The helper then exits with code 3.
- `error <plain words>`, exit code 1.

Closing its stdin (or the parent dying) makes it hide and detach the window, repaint the desktop and exit 0.

`rsmps-wallpaper.exe inspect` prints the desktop window tree (class, handle, styles, rect), for bug reports.
`rsmps-wallpaper.exe self-test` tests the pure decisions (layout and cover), exit code 0 or 1.

### Two desktop layouts

- **Classic** (Windows 10, Windows 11 up to 23H2): message `0x052C` makes Explorer create a top-level `WorkerW` behind the one that holds
  `SHELLDLL_DefView`. The window becomes its child.
- **Raised** (Windows 11 24H2 and later): `Progman` has `WS_EX_NOREDIRECTIONBITMAP`; the icons (`SHELLDLL_DefView`) and the wallpaper `WorkerW` are both
  its children. The window becomes a `WS_EX_LAYERED` child of `Progman`, alpha 255, directly under `SHELLDLL_DefView` and above `WorkerW`.
  Before `0x052C` that `WorkerW` does not exist and the icons' window paints the desktop picture itself, over ours: the message is needed here
  too. A child that is not layered is never drawn there. The layered attributes are set before `SetParent`.

The layout is recognised from the windows themselves, never from the Windows version.

## When it pauses

- A window covers the whole primary monitor (game, full-screen video): `fullscreen`.
- A maximised window covers the desktop, so nobody sees the wallpaper: `maximized`.
- The computer is locked or asleep: `locked`.
- The person paused it from the tray icon: `user`. This one wins and stays until they press Play.

Paused means the player's clock stands still and nothing is drawn.

## Safety

The wallpaper process has no network, no permissions, no downloads and no navigation. It serves the app's own files and the current slot, nothing else. Sound is off.
