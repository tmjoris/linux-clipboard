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
# GNOME caches an extension's code by file path, so a running copy can only be
# replaced by loading the new code from a folder it has not seen. Keep the
# newest two such folders (the running one and this one).
live_root="${XDG_DATA_HOME:-$HOME/.local/share}/linux-clipboard/live"
live="$live_root/$(date +%s%N)/$uuid"
mkdir -p "$live"
cp "$here"/*.js "$here"/metadata.json "$here"/stylesheet.css "$live"/
ls -1d "$live_root"/*/ 2>/dev/null | sort -r | tail -n +3 | xargs -r rm -rf

echo "Installed to $dest"
echo
echo "It starts (or updates) at your next login. To start or update it now"
echo "instead, press Alt+F2, type lg, press Enter, paste this line into the box"
echo "at the bottom and press Enter:"
echo
echo "const m=Main.extensionManager, u='$uuid', o=m.lookup(u); if (o) await m.unloadExtension(o); await m.loadExtension(m.createExtensionObject(u, Gio.File.new_for_path('$live'), 2))"
echo
echo "Then press Esc and use Super+V."
