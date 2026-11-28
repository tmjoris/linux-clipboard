#!/usr/bin/env bash
# Starts a second GNOME Shell inside a window, so the extension can be tested
# without logging out. Its log messages and errors print to this terminal.
set -euo pipefail

major=$(gnome-shell --version | grep -oE '[0-9]+' | head -n 1)
export MUTTER_DEBUG_DUMMY_MODE_SPECS=${MUTTER_DEBUG_DUMMY_MODE_SPECS:-1366x768}

if (( major >= 49 )); then
    # GNOME 49 replaced --nested with --devkit, which needs the Mutter devkit
    # installed (on Ubuntu: sudo apt install mutter-dev-bin).
    exec dbus-run-session gnome-shell --devkit --wayland
else
    exec dbus-run-session -- gnome-shell --nested --wayland
fi
