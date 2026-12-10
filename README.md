# GPaste Panel

GPaste Panel adds a Windows-style clipboard history to GNOME. Press **Super+V**
and a small panel opens beside your text cursor, or at the mouse pointer if the
app doesn't report its cursor. It lists what you copied: text, pictures and
screenshots. Click an item, or press Enter on it, and it is pasted into the
app you were using.

![The clipboard panel with text, a screenshot and a pinned item](screenshots/clipboard.png)

It is built on the [GPaste](https://github.com/Keruspe/GPaste) daemon, which
records the clipboard in the background. This repo only adds the panel.

## Using it

1. Copy a few things: a sentence, a screenshot (Print Screen, then "copy"), a picture.
2. Press **Super+V**. The newest item is at the top. Screenshots show as thumbnails.
3. Click an item, or use the arrow keys and Enter, to paste it.
4. Click the pin to keep an item. Pinned items survive **Clear all**, restarts and
   GPaste's history limit.
5. Click **…** and the bin to delete one item. **Clear all** removes everything that isn't pinned.
6. The other tabs insert emoji, kaomoji and symbols. Start typing to search.
   What you pick shows up under the heart tab.

| Emoji, kaomoji, symbols and recent | Deleting an item | Dark style |
|---|---|---|
| ![](screenshots/tabs.png) | ![](screenshots/delete.png) | ![](screenshots/dark.png) |

Keys: **Super+V** opens and closes it, the arrow keys and Tab move between items,
Enter pastes, Delete removes the selected item, Ctrl+P pins it, and Esc closes the panel.

## Differences from Windows

- No GIF tab. Windows' GIF search uses a web service.
- Pasting sends Ctrl+V. Terminals get Ctrl+Shift+V instead. GPaste stores
  plain text, so every paste is "paste as text".
- GNOME uses Super+V for the notification list. While the extension is on,
  that shortcut moves to Super+M only, and it is put back when the extension is turned off.

## Installing (Ubuntu 24.04 and later, GNOME 46–48)

```sh
sudo apt install gpaste-2 gir1.2-gpaste-2   # the GPaste daemon (version 45.x)
./install.sh                                # copies this extension into ~/.local/share
```

If Ubuntu's package servers are out of reach, Debian's GPaste 45.3 packages
(`gpaste-2`, `gir1.2-gpaste-2`, `libgpaste-2`, `libgpaste-2-common` from
[deb.debian.org](https://deb.debian.org/debian/pool/main/g/gpaste/)) install
the same way with `sudo apt install ./*.deb`.

Log out and back in, then run `gnome-extensions enable gpaste-panel@tmjoris.github.io`.

## How it's built

- `extension.js`: claims Super+V and frees it from the notification list.
- `panel.js`: the panel. It reads GPaste's history over D-Bus with `GPaste.Client`.
- `paste.js`: sets the clipboard with `St.Clipboard`, then sends the paste keys
  through a Clutter virtual keyboard. Emoji go through the input method, so the
  clipboard isn't touched.
- `store.js`: pinned items and recent picks, in `~/.local/share/gpaste-panel/`.
  Pinned images are copied there.
- Emoji come from GNOME Shell's own on-screen keyboard data.

## History

This repo started as Clipshelf, a TypeScript clipboard extension. Its code is
still in the git history before the commit that removed it.

## License

GPL-3.0, see [LICENSE](LICENSE). GPaste itself is BSD-2-Clause, by Marc-Antoine Perennou.
