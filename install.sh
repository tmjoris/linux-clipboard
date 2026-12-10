#!/bin/sh
# Install GPaste Panel for the current user.
# Needs the GPaste daemon and its typelib: sudo apt install gpaste-2 gir1.2-gpaste-2
set -eu
here=$(cd "$(dirname "$0")" && pwd)
uuid=gpaste-panel@tmjoris.github.io
dest="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/$uuid"
mkdir -p "$dest"
cp "$here"/*.js "$here"/metadata.json "$here"/stylesheet.css "$dest"/
echo "Installed to $dest"
echo "Log out and back in once (Wayland), then: gnome-extensions enable $uuid"
