#!/bin/sh
# Install Linux Clipboard for the current user. No other packages are needed.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
uuid=linux-clipboard@tmjoris.github.io
exts="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions"
dest="$exts/$uuid"
mkdir -p "$dest"
cp "$here"/*.js "$here"/metadata.json "$here"/stylesheet.css "$dest"/

# This extension used to be called GPaste Panel; remove that copy.
old="$exts/gpaste-panel@tmjoris.github.io"
if [ -d "$old" ]; then
    gnome-extensions disable gpaste-panel@tmjoris.github.io 2>/dev/null || true
    rm -rf "$old"
    echo "Removed the old GPaste Panel extension"
fi

# Turn it on for the next login. (gnome-extensions enable only works once
# GNOME has loaded the extension, which on Wayland needs a new login.)
python3 - "$uuid" <<'PY'
import ast, subprocess, sys
uuid = sys.argv[1]
get = lambda key: subprocess.run(["gsettings", "get", "org.gnome.shell", key], capture_output=True, text=True).stdout.strip().removeprefix("@as ")
enabled, disabled = ast.literal_eval(get("enabled-extensions")), ast.literal_eval(get("disabled-extensions"))
wanted = [u for u in enabled if u != "gpaste-panel@tmjoris.github.io"]  # the old name
if uuid not in wanted:
    wanted.append(uuid)
if wanted != enabled:
    subprocess.run(["gsettings", "set", "org.gnome.shell", "enabled-extensions", str(wanted)], check=True)
if uuid in disabled:
    subprocess.run(["gsettings", "set", "org.gnome.shell", "disabled-extensions", str([u for u in disabled if u != uuid])], check=True)
PY
echo "Installed to $dest"
echo
echo "It starts at your next login. To start it now instead, press Alt+F2, type lg,"
echo "press Enter, paste this line into the box at the bottom and press Enter:"
echo
echo "const m=Main.extensionManager, u='$uuid'; await m.loadExtension(m.createExtensionObject(u, Gio.File.new_for_path('$dest'), 2)); m.enableExtension(u)"
echo
echo "Then press Esc and use Super+V."
