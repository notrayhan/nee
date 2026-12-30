# desktop-pet

Open-source desktop companion for AI coding workflows, built with Tauri v2, Rust, and vanilla TypeScript on HTML5 Canvas.

Inspired by [MihCWats/cursor-paws](https://github.com/MihCWats/cursor-paws), `desktop-pet` perches in a corner of your screen, watches your OpenCode sessions, and gives you a floating bubble for quick prompts and clipboard actions.

## Features (v1)

- OpenCode session watcher: reads OpenCode's local SQLite database read-only (v2 `session_v2` and legacy `session`/`message`/`part` tables), tracks working, waiting, done, and failed states, and opens sessions with `opencode://` or `openchamber://` deep links.
- Quick prompt runner: sends short prompts to OpenCode from the floating bubble and displays the reply inline. On Windows, it falls back to `wsl.exe` when OpenCode is not on the Windows `PATH`.
- Clipboard actions: right-click the pet or open the Ask tab to summarize, explain, or fix clipboard text.
- Procedural Canvas companions: choose Cat, Fox, or Owl with four color palettes, corner perch snapping, focus mode, reduced motion, and dark, light, or system themes.
- Tray and global hotkey: toggle the bubble with `CommandOrControl+Shift+Space` or from the system tray menu.

## Layout

- `crates/pet-core`: pure Rust core crate containing the pluggable `Provider` seam, session state machine, OpenCode SQL queries, row parser, deep-link encoder, clipboard prompt builder, and settings model.
- `src-tauri`: Tauri v2 desktop shell with read-only bundled SQLite (`rusqlite`), background watcher thread, CLI prompt runner, tray menu, and global shortcut.
- `src`: vanilla TypeScript frontend with HTML5 Canvas pet renderers, floating bubble UI, and a typed bridge seam with an in-memory browser preview adapter.

## Development

Run the core Rust tests (no WebKit or native SQLite dev libraries required):

```bash
cargo test
```

Run the frontend in browser preview mode (uses sample sessions):

```bash
npm install
npm run dev
```

Build the desktop app natively:

```bash
npm run tauri dev
npm run tauri build
```

## Platform Notes

- Windows 11: WebView2 is built in. Set a WSL distro name in Settings if OpenCode runs inside WSL2 rather than native Windows.
- Ubuntu: install `libwebkit2gtk-4.1-dev`, `libappindicator3-dev`, `librsvg2-dev`, and `patchelf` before running `npm run tauri build`. Always-on-top overlay placement works best on X11; Wayland compositors may restrict exact positioning.
- macOS: builds natively via Xcode Command Line Tools or GitHub Actions.

## License

MIT. See [LICENSE](LICENSE).
