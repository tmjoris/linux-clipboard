/*
 * This file is part of Linux Clipboard.
 *
 * Clipboard history, pinned items and recently used emoji/symbols, saved in
 * ~/.local/share/linux-clipboard. Images are stored as files named after
 * their SHA-256 checksum, so the same picture copied twice is stored once.
 */

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const DATA_DIR = GLib.build_filenamev([GLib.get_user_data_dir(), 'linux-clipboard']);
const IMAGES_DIR = GLib.build_filenamev([DATA_DIR, 'images']);
const STATE_FILE = GLib.build_filenamev([DATA_DIR, 'state.json']);

// Earlier versions of this extension, and the GPaste history they read.
const OLD_PANEL_DIR = GLib.build_filenamev([GLib.get_user_data_dir(), 'gpaste-panel']);
const GPASTE_HISTORY = GLib.build_filenamev([GLib.get_user_data_dir(), 'gpaste', 'history.xml']);

export const MAX_ITEMS = 25;           // unpinned items kept, as on Windows
export const MAX_TEXT = 1024 * 1024;   // characters
export const MAX_IMAGE = 20 * 1024 * 1024; // bytes
const MAX_RECENT = 40;

const IMAGE_EXT = {'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/bmp': 'bmp'};

function readFile(path) {
    try {
        const [ok, bytes] = GLib.file_get_contents(path);
        if (ok)
            return new TextDecoder().decode(bytes);
    } catch (e) {
        if (!e.matches?.(GLib.FileError, GLib.FileError.NOENT))
            logError(e, `Linux Clipboard: could not read ${path}`);
    }
    return null;
}

function readJson(path) {
    const text = readFile(path);
    try {
        return text ? JSON.parse(text) : null;
    } catch (e) {
        logError(e, `Linux Clipboard: ${path} is not valid JSON`);
        return null;
    }
}

function exists(path) {
    return GLib.file_test(path, GLib.FileTest.EXISTS);
}

function copyInto(path, dir) {
    const dest = GLib.build_filenamev([dir, GLib.path_get_basename(path)]);
    if (!exists(dest)) {
        Gio.File.new_for_path(path).copy(Gio.File.new_for_path(dest), Gio.FileCopyFlags.NONE, null, null);
        GLib.chmod(dest, 0o600);
    }
    return dest;
}

export class Store {
    constructor() {
        GLib.mkdir_with_parents(IMAGES_DIR, 0o700);
        this._listeners = new Set();
        const state = readJson(STATE_FILE);
        if (state) {
            this.history = Array.isArray(state.history) ? state.history : [];
            this.recent = Array.isArray(state.recent) ? state.recent : [];
            this.removedSuperV = !!state.removedSuperV;
        } else {
            this.history = [];
            this.recent = [];
            this.removedSuperV = false;
            this._migrate();
            this.save();
        }
        this.history = this.history.filter(e => e.kind !== 'Image' || exists(e.value));
    }

    // First run: bring over pins, recent picks and the Super+V flag from the
    // GPaste-based version, then the newest items of GPaste's own history.
    _migrate() {
        const old = readJson(GLib.build_filenamev([OLD_PANEL_DIR, 'state.json']));
        if (old) {
            this.recent = Array.isArray(old.recent) ? old.recent : [];
            this.removedSuperV = !!old.removedSuperV;
        }
        const pins = Array.isArray(old?.pinned) ? old.pinned : [];
        try {
            for (const p of pins.reverse()) {
                if (p.kind === 'Text')
                    this._insert('Text', p.value, true);
                else if (p.kind === 'Image' && exists(p.value))
                    this._insert('Image', copyInto(p.value, IMAGES_DIR), true);
            }
            const xml = readFile(GPASTE_HISTORY);
            if (xml) {
                const items = [];
                for (const m of xml.matchAll(/<item kind="(Text|Image)"[^>]*>\s*<value>([\s\S]*?)<\/value>/g)) {
                    // A value can be split over several CDATA sections.
                    const value = [...m[2].matchAll(/<!\[CDATA\[([\s\S]*?)\]\]>/g)].map(c => c[1]).join('');
                    if (m[1] === 'Text' && value && value.length <= MAX_TEXT)
                        items.push(['Text', value]);
                    else if (m[1] === 'Image' && exists(value))
                        items.push(['Image', value]);
                    if (items.length >= MAX_ITEMS)
                        break;
                }
                // GPaste lists newest first; insert oldest first so the order is kept.
                for (const [kind, value] of items.reverse())
                    this._insert(kind, kind === 'Image' ? copyInto(value, IMAGES_DIR) : value, false);
            }
        } catch (e) {
            logError(e, 'Linux Clipboard: could not import old history');
        }
        this._trim();
    }

    save() {
        const json = JSON.stringify({
            history: this.history,
            recent: this.recent,
            removedSuperV: this.removedSuperV,
        });
        try {
            GLib.file_set_contents(STATE_FILE, json);
            GLib.chmod(STATE_FILE, 0o600);
        } catch (e) {
            logError(e, 'Linux Clipboard: could not save state');
        }
    }

    connectChanged(fn) {
        this._listeners.add(fn);
        return fn;
    }

    disconnectChanged(fn) {
        this._listeners.delete(fn);
    }

    _changed() {
        this.save();
        for (const fn of this._listeners)
            fn();
    }

    static key(kind, value) {
        return kind === 'Image' ? `Image:${GLib.path_get_basename(value)}` : `${kind}:${value}`;
    }

    // Put an item at the top. Copying something already in the history moves
    // it up instead of adding a second copy, and keeps its pin.
    _insert(kind, value, pinned) {
        const key = Store.key(kind, value);
        const existing = this.history.find(e => Store.key(e.kind, e.value) === key);
        this.history = this.history.filter(e => e !== existing);
        this.history.unshift({
            id: existing?.id ?? GLib.uuid_string_random(),
            kind,
            value,
            pinned: pinned || !!existing?.pinned,
            time: Math.floor(Date.now() / 1000),
        });
    }

    // Drop the oldest unpinned items past the limit, and image files nothing uses.
    _trim() {
        let unpinned = 0;
        this.history = this.history.filter(e => e.pinned || ++unpinned <= MAX_ITEMS);
        const used = new Set(this.history.filter(e => e.kind === 'Image').map(e => GLib.path_get_basename(e.value)));
        try {
            const dir = Gio.File.new_for_path(IMAGES_DIR);
            const files = dir.enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
            let info;
            while ((info = files.next_file(null))) {
                if (!used.has(info.get_name()))
                    dir.get_child(info.get_name()).delete(null);
            }
            files.close(null);
        } catch (e) {
            logError(e, 'Linux Clipboard: could not clean up images');
        }
    }

    addText(text) {
        if (!text || text.length > MAX_TEXT)
            return;
        if (this.history[0]?.kind === 'Text' && this.history[0].value === text)
            return;
        this._insert('Text', text, false);
        this._trim();
        this._changed();
    }

    addImage(bytes, mime) {
        const size = bytes.get_size();
        if (size === 0 || size > MAX_IMAGE)
            return;
        const sum = GLib.compute_checksum_for_bytes(GLib.ChecksumType.SHA256, bytes);
        const path = GLib.build_filenamev([IMAGES_DIR, `${sum}.${IMAGE_EXT[mime] ?? 'png'}`]);
        if (this.history[0]?.kind === 'Image' && this.history[0].value === path)
            return;
        if (!exists(path)) {
            try {
                GLib.file_set_contents(path, bytes.get_data());
                GLib.chmod(path, 0o600);
            } catch (e) {
                logError(e, 'Linux Clipboard: could not save image');
                return;
            }
        }
        this._insert('Image', path, false);
        this._trim();
        this._changed();
    }

    setPinned(id, pinned) {
        const entry = this.history.find(e => e.id === id);
        if (!entry)
            return;
        entry.pinned = pinned;
        this._trim();
        this._changed();
    }

    remove(id) {
        this.history = this.history.filter(e => e.id !== id);
        this._trim();
        this._changed();
    }

    // Like Windows: everything goes except pinned items.
    clear() {
        this.history = this.history.filter(e => e.pinned);
        this._trim();
        this._changed();
    }

    addRecent(text) {
        this.recent = [text, ...this.recent.filter(t => t !== text)].slice(0, MAX_RECENT);
        this.save();
    }
}
