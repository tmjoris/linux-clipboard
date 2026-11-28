# Clipshelf

Clipboard history for GNOME Shell (Ubuntu's desktop) in a keyboard-first popup.

Press **Super+Shift+V**, type to search, press **Enter** to paste.

## What it aims to do better

- **It opens a popup where you are working.** You don't have to go to a panel menu at the top of the screen.
- **Private by default.** History is kept in memory only and is never written to disk. Copies that password managers mark as secret (`x-kde-passwordManagerHint`) are never saved. Private mode pauses saving, and nothing is saved while the screen is locked.
- **Pasting works in terminals.** Auto-paste sends Ctrl+Shift+V to known terminals and Ctrl+V everywhere else. It never types into a window other than the one you came from.
- **Small, tested core.** The history rules live in [src/history.ts](src/history.ts) with no GNOME dependencies, and are covered by unit tests.

## Keys in the popup

| Key | Action |
|---|---|
| Type | Search (every word must match, case ignored) |
| ↑ / ↓, Page Up / Page Down | Move the selection |
| Enter | Paste the selected item (or only copy it, if auto-paste is off) |
| Ctrl+P | Pin or unpin. Pinned items stay at the top and survive "Clear all" |
| Shift+Delete | Remove the selected item |
| Esc, or click outside | Close |

Why not Super+V? GNOME Shell already uses Super+V to open the notification list.

## Supported versions

GNOME Shell 46–51, which covers Ubuntu 24.04 LTS through 26.10. Each version must be tested before a release. See the checklist below.

## Development

The code is TypeScript, compiled to the JavaScript (GJS) that GNOME Shell runs. The types come from the [`@girs`](https://github.com/gjsify/types) packages.

```sh
npm install       # once
npm test          # unit tests (works on any OS)
npm run check     # type-check against the GNOME Shell 51 APIs
npm run build     # compile into dist/
```

You can run the extension itself only on a GNOME desktop, such as an Ubuntu VM or a real install:

```sh
./scripts/install.sh      # build, pack, install and enable for your user
./scripts/run-nested.sh   # open a test GNOME Shell in a window; logs print here
```

On Wayland the running Shell can't be restarted. Use the nested session, or log out and back in. On GNOME 49+, the nested session needs the Mutter devkit (`sudo apt install mutter-dev-bin`).

Watch for errors from your real session with `journalctl -f -o cat /usr/bin/gnome-shell`.

### Layout

| File | Purpose |
|---|---|
| [src/extension.ts](src/extension.ts) | Entry point: wires everything up in `enable()` and tears it down in `disable()` |
| [src/history.ts](src/history.ts) | History rules: order, duplicates, pinning, limits, search. No GNOME imports |
| [src/clipboardWatcher.ts](src/clipboardWatcher.ts) | Watches clipboard changes and skips secret copies |
| [src/popup.ts](src/popup.ts) | The popup UI and its keyboard handling |
| [src/paster.ts](src/paster.ts) | Sets the clipboard and sends the paste keystroke |
| [src/prefs.ts](src/prefs.ts) | Preferences window (libadwaita) |
| [schemas/](schemas/) | GSettings keys |

### Manual test checklist (run on each GNOME version)

- [ ] Copy text in several apps; it appears at the top, and copying it again doesn't duplicate it
- [ ] Copy a password from KeePassXC; it does **not** appear
- [ ] Private mode on: copies are not saved, and the popup shows the notice
- [ ] Enter pastes into a text editor, a browser field, and GNOME Terminal / Ptyxis
- [ ] Auto-paste off: Enter only copies
- [ ] Pin, unpin, remove, and "Clear all" keeps pinned items
- [ ] Popup stays on screen near every edge and on a second monitor
- [ ] Lock the screen: the popup closes, the shortcut does nothing, and history is still there after unlocking
- [ ] Disable and re-enable the extension: no errors in the log
- [ ] Light and dark styles, and Ubuntu's Yaru theme, are readable

## Why it stays enabled on the lock screen

`metadata.json` lists the `unlock-dialog` session mode. Otherwise GNOME disables the extension on every lock, and history kept in memory would be lost each time. While the screen is locked, the watcher saves nothing and the shortcut is not active.

## Roadmap

- Shortcut editor in preferences, with an option to take over Super+V
- Images in history
- Screen-reader pass (announce the selected row with Orca)
- Translations (`po/` and a `.pot` template)
- Optional, encrypted saving of pinned items across logins
- ESLint with the GNOME Shell style rules

## License

GPL-3.0-or-later. See [LICENSE](LICENSE).
