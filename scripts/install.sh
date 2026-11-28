#!/usr/bin/env bash
# Builds the extension, installs it for the current user and enables it.
# Run on Ubuntu (or any GNOME system) from the project folder: ./scripts/install.sh
set -euo pipefail
cd "$(dirname "$0")/.."

npm run build

uuid=$(node -p "JSON.parse(require('fs').readFileSync('metadata.json', 'utf8')).uuid")
extra_sources=()
for file in dist/*.js; do
    name=$(basename "$file")
    case "$name" in extension.js|prefs.js) ;; *) extra_sources+=("--extra-source=$name") ;; esac
done

gnome-extensions pack dist --force --out-dir=. \
    --schema=schemas/org.gnome.shell.extensions.clipshelf.gschema.xml \
    "${extra_sources[@]}"
gnome-extensions install --force "$uuid.shell-extension.zip"

# Enable it through GSettings: the running Shell does not know about a newly
# installed extension until the next login, so `gnome-extensions enable` would fail.
enabled=$(gsettings get org.gnome.shell enabled-extensions)
if [[ "$enabled" != *"'$uuid'"* ]]; then
    if [[ "$enabled" == "@as []" || "$enabled" == "[]" ]]; then
        enabled="['$uuid']"
    else
        enabled="${enabled%]}, '$uuid']"
    fi
    gsettings set org.gnome.shell enabled-extensions "$enabled"
fi

echo
echo "Installed $uuid."
echo "Test it in a nested session with ./scripts/run-nested.sh, or log out and back in."
