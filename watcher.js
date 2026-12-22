/*
 * This file is part of Linux Clipboard.
 *
 * Records what is copied. GNOME Shell owns the clipboard on Wayland, so the
 * extension sees every change without a separate background program.
 */

import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import St from 'gi://St';

const TEXT_TYPES = ['text/plain;charset=utf-8', 'text/plain', 'UTF8_STRING', 'STRING', 'TEXT'];
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/bmp'];
// Password managers mark secrets with this; such copies are never saved.
const SECRET_TYPES = ['x-kde-passwordManagerHint'];
// Copied files. Windows' clipboard history leaves them out too.
const FILE_TYPES = ['x-special/gnome-copied-files', 'application/x-kde-cutselection'];

export class ClipboardWatcher {
    constructor(store) {
        this._store = store;
        this._selection = global.display.get_selection();
        this._ownerId = this._selection.connect('owner-changed', (_sel, type) => {
            if (type === Meta.SelectionType.SELECTION_CLIPBOARD)
                this._schedule();
        });
    }

    // Apps sometimes set the clipboard several times in a row; read once it settles.
    _schedule() {
        if (this._timeoutId)
            GLib.source_remove(this._timeoutId);
        this._timeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 150, () => {
            this._timeoutId = 0;
            this._read();
            return GLib.SOURCE_REMOVE;
        });
    }

    _read() {
        const clipboard = St.Clipboard.get_default();
        const mimes = clipboard.get_mimetypes(St.ClipboardType.CLIPBOARD);
        if (!mimes.length || mimes.some(m => SECRET_TYPES.includes(m) || FILE_TYPES.includes(m)))
            return;

        // Prefer text when both are offered (an office app copying cells also
        // offers a picture of them); take the image only when there is no text.
        if (mimes.some(m => TEXT_TYPES.includes(m))) {
            clipboard.get_text(St.ClipboardType.CLIPBOARD, (_c, text) => {
                if (this._store)
                    this._store.addText(text);
            });
            return;
        }
        const image = IMAGE_TYPES.find(t => mimes.includes(t));
        if (image) {
            clipboard.get_content(St.ClipboardType.CLIPBOARD, image, (_c, bytes) => {
                if (this._store && bytes)
                    this._store.addImage(bytes, image);
            });
        }
    }

    destroy() {
        if (this._timeoutId)
            GLib.source_remove(this._timeoutId);
        this._timeoutId = 0;
        this._selection.disconnect(this._ownerId);
        this._store = null;
    }
}
