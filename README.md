# Linux Clipboard

Linux Clipboard adds a Windows-style clipboard history to GNOME. Press
**Super+V** and a small panel opens beside your text cursor, or at the mouse
pointer if the app doesn't report its cursor. It lists what you copied: text,
pictures and screenshots. Click an item, or press Enter on it, and it is pasted
into the app you were using.

![The clipboard panel with text, a screenshot and a pinned item](screenshots/clipboard.png)

It is a single GNOME Shell extension: no other programs or packages are needed.

## Using it

1. Copy a few things: a sentence, a screenshot (Print Screen, then "copy"), a picture.
2. Press **Super+V**. The newest item is at the top. Screenshots show as thumbnails.
3. Click an item, or use the arrow keys and Enter, to paste it.
4. Click the pin to keep an item. Pinned items survive **Clear all** and the
   25-item limit.
5. Click **…** and the bin to delete one item. **Clear all** removes everything that isn't pinned.
6. The other tabs insert emoji, kaomoji and symbols. Start typing to search.
   What you pick shows up under the heart tab.

| Emoji, kaomoji, symbols and recent | Deleting an item | Dark style |
|---|---|---|
| ![](screenshots/tabs.png) | ![](screenshots/delete.png) | ![](screenshots/dark.png) |

Keys: **Super+V** opens and closes it, the arrow keys and Tab move between items,
Enter pastes, Delete removes the selected item, Ctrl+P pins it, and Esc closes the panel.

## What it saves

- The last 25 copies (text and images), plus every pinned item, in
  `~/.local/share/linux-clipboard/`, readable only by you. History is kept
  across restarts.
- Copying something that is already in the list moves it to the top instead of
  adding it twice.
- Not saved: copies that password managers mark as secret, copied files (as on
  Windows), text over 1 million characters and images over 20 MB. Nothing is
  recorded while the screen is locked.

## Differences from Windows

- No GIF tab. Windows' GIF search uses a web service.
- Windows clears unpinned items when you restart; this keeps them.
- Pasting sends Ctrl+V. Terminals get Ctrl+Shift+V instead. Text is always
  pasted as plain text.
- GNOME uses Super+V for the notification list. While the extension is on,
  that shortcut moves to Super+M only, and it is put back when the extension is turned off.

## Installing (GNOME 46–50, for example Ubuntu 24.04 and later)

```sh
git clone https://github.com/tmjoris/linux-clipboard.git
cd linux-clipboard
./install.sh
```

It starts at your next login. To start it right away instead, press Alt+F2,
type `lg`, press Enter, and paste the line that `install.sh` prints into the box
at the bottom of that window (GNOME's Looking Glass console), then press Esc.

Updating works the same way: `git pull`, `./install.sh`, then paste the new line
it prints. No logout is needed.

### Coming from GPaste Panel

Earlier versions were called GPaste Panel and needed the GPaste daemon.
`install.sh` removes the old extension, and the first start imports your
pinned items and the newest 25 items of GPaste's history (text and images).
After that GPaste is no longer used. You can remove it with
`sudo apt remove gpaste-2 gir1.2-gpaste-2 libgpaste-2 libgpaste-2-common`.

## How it's built

- `watcher.js`: records the clipboard. GNOME Shell owns the clipboard on
  Wayland, so the extension sees each change (`Meta.Selection` "owner-changed")
  and reads it with `St.Clipboard`.
- `store.js`: the history, pins and recent picks in `state.json`; images saved
  as files named after their SHA-256 checksum.
- `panel.js`: the panel.
- `paste.js`: sets the clipboard with `St.Clipboard`, then sends the paste keys
  through a Clutter virtual keyboard. Emoji go through the input method, so the
  clipboard isn't touched.
- `extension.js`: claims Super+V and frees it from the notification list.
- Emoji come from GNOME Shell's own on-screen keyboard data.
- Starting or updating without logging out: GNOME caches an extension's code by
  file path, so `install.sh` also copies it to a new folder under
  `~/.local/share/linux-clipboard/live/`, and the Looking Glass line unloads the
  running copy and loads that folder. Two things keep this working: the class
  names in `panel.js` get a new suffix on every load (GNOME can't register the
  same name twice), and `version` in `metadata.json` stays the same (GNOME
  refuses to reload a different version without a logout).

## History

This repo started as Clipshelf, a TypeScript clipboard extension. Its code is
still in the git history before the commit that removed it. The next version,
GPaste Panel, was built on [GPaste](https://github.com/Keruspe/GPaste).

## License

GPL-3.0, see [LICENSE](LICENSE).
