/*
 * This file is part of GPaste Panel, a fork of GPaste.
 *
 * Pinned clipboard items and recently used emoji/symbols, kept outside the
 * GPaste history so that "Clear all" and the history size limit never drop them.
 */

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const DATA_DIR = GLib.build_filenamev([GLib.get_user_data_dir(), 'gpaste-panel']);
const PINNED_DIR = GLib.build_filenamev([DATA_DIR, 'pinned']);
const STATE_FILE = GLib.build_filenamev([DATA_DIR, 'state.json']);
const MAX_RECENT = 40;

function readJson(path, fallback) {
    try {
        const [ok, bytes] = GLib.file_get_contents(path);
        if (ok)
            return JSON.parse(new TextDecoder().decode(bytes));
    } catch (e) {
        if (!e.matches?.(GLib.FileError, GLib.FileError.NOENT))
            logError(e, 'GPaste Panel: could not read state');
    }
    return fallback;
}

export class Store {
    constructor() {
        GLib.mkdir_with_parents(PINNED_DIR, 0o700);
        const state = readJson(STATE_FILE, {});
        this.pinned = Array.isArray(state.pinned) ? state.pinned : [];
        this.recent = Array.isArray(state.recent) ? state.recent : [];
        this.removedSuperV = !!state.removedSuperV;
        // Drop pinned images whose file has gone missing.
        this.pinned = this.pinned.filter(p => p.kind !== 'Image' || GLib.file_test(p.value, GLib.FileTest.EXISTS));
    }

    save() {
        const json = JSON.stringify({
            pinned: this.pinned,
            recent: this.recent,
            removedSuperV: this.removedSuperV,
        }, null, 1);
        try {
            GLib.file_set_contents(STATE_FILE, json);
        } catch (e) {
            logError(e, 'GPaste Panel: could not save state');
        }
    }

    // Two entries are the same item when they hold the same text, or the same
    // image file name (GPaste names image files after their SHA-256 checksum).
    static key(kind, value) {
        if (kind === 'Image')
            return `Image:${GLib.path_get_basename(value)}`;
        return `${kind}:${value}`;
    }

    findPinned(kind, value) {
        const k = Store.key(kind, value);
        return this.pinned.find(p => Store.key(p.kind, p.value) === k) ?? null;
    }

    pin(kind, value) {
        if (this.findPinned(kind, value))
            return;
        let stored = value;
        if (kind === 'Image') {
            // Keep our own copy: GPaste deletes the file when the item leaves its history.
            stored = GLib.build_filenamev([PINNED_DIR, GLib.path_get_basename(value)]);
            try {
                Gio.File.new_for_path(value).copy(Gio.File.new_for_path(stored),
                    Gio.FileCopyFlags.OVERWRITE, null, null);
            } catch (e) {
                logError(e, 'GPaste Panel: could not copy pinned image');
                return;
            }
        }
        this.pinned.push({kind, value: stored});
        this.save();
    }

    unpin(kind, value) {
        const p = this.findPinned(kind, value);
        if (!p)
            return;
        this.pinned = this.pinned.filter(x => x !== p);
        if (p.kind === 'Image')
            GLib.unlink(p.value);
        this.save();
    }

    addRecent(text) {
        this.recent = [text, ...this.recent.filter(t => t !== text)].slice(0, MAX_RECENT);
        this.save();
    }
}
