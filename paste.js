/*
 * This file is part of GPaste Panel, a fork of GPaste.
 *
 * Puts content on the clipboard and pastes it into the window that was
 * focused before the panel opened, the way Windows' Win+V does.
 */

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

// Terminals paste with Ctrl+Shift+V; everything else with Ctrl+V.
const TERMINALS = [
    'gnome-terminal', 'org.gnome.terminal', 'kgx', 'org.gnome.console',
    'ptyxis', 'org.gnome.ptyxis', 'kitty', 'alacritty', 'wezterm',
    'org.wezfurlong.wezterm', 'tilix', 'com.gexperts.tilix', 'konsole',
    'org.kde.konsole', 'xterm', 'uxterm', 'terminator', 'foot', 'footclient',
    'ghostty', 'com.mitchellh.ghostty', 'blackbox', 'com.raggesilver.blackbox',
    'terminology', 'xfce4-terminal', 'qterminal', 'lxterminal', 'mate-terminal',
];

function isTerminal(window) {
    const cls = (window?.get_wm_class() ?? '').toLowerCase();
    const app = (window?.get_gtk_application_id?.() ?? '').toLowerCase();
    return TERMINALS.some(t => cls === t || cls.startsWith(`${t}-`) || app === t);
}

export class Paster {
    constructor() {
        const seat = Clutter.get_default_backend().get_default_seat();
        this._keyboard = seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
        this._timeouts = new Set();
    }

    destroy() {
        for (const id of this._timeouts)
            GLib.source_remove(id);
        this._timeouts.clear();
        this._keyboard?.run_dispose();
        this._keyboard = null;
    }

    _later(ms, fn) {
        const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
            this._timeouts.delete(id);
            fn();
            return GLib.SOURCE_REMOVE;
        });
        this._timeouts.add(id);
    }

    _press(keyvals) {
        let t = GLib.get_monotonic_time();
        for (const k of keyvals)
            this._keyboard.notify_keyval(t++, k, Clutter.KeyState.PRESSED);
        for (const k of [...keyvals].reverse())
            this._keyboard.notify_keyval(t++, k, Clutter.KeyState.RELEASED);
    }

    _refocus(window) {
        if (window && global.display.focus_window !== window)
            window.activate(global.get_current_time());
    }

    setText(text) {
        St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, text);
    }

    setImage(path) {
        const [, contents] = Gio.File.new_for_path(path).load_contents(null);
        St.Clipboard.get_default().set_content(St.ClipboardType.CLIPBOARD, 'image/png',
            new GLib.Bytes(contents));
    }

    // Send the paste shortcut to `window` once the panel has let go of the keyboard.
    paste(window, delay = 120) {
        this._later(delay, () => {
            this._refocus(window);
            this._later(30, () => {
                const keys = isTerminal(window)
                    ? [Clutter.KEY_Control_L, Clutter.KEY_Shift_L, Clutter.KEY_v]
                    : [Clutter.KEY_Control_L, Clutter.KEY_v];
                this._press(keys);
            });
        });
    }

    // Type a short string (an emoji, a symbol) without touching the clipboard.
    // Uses the input method when the app supports it, else falls back to a paste.
    insert(window, text) {
        this._later(120, () => {
            this._refocus(window);
            this._later(30, () => {
                const im = Main.inputMethod;
                if (im?.currentFocus) {
                    im.commit(text);
                    return;
                }
                const clipboard = St.Clipboard.get_default();
                clipboard.get_text(St.ClipboardType.CLIPBOARD, (_c, previous) => {
                    this.setText(text);
                    this.paste(window, 0);
                    // Put back what was on the clipboard before.
                    if (previous !== null)
                        this._later(400, () => this.setText(previous));
                });
            });
        });
    }
}
