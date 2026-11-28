// SPDX-License-Identifier: GPL-3.0-or-later

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import type Meta from 'gi://Meta';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

/**
 * Window classes of terminals, which paste with Ctrl+Shift+V because Ctrl+V
 * means something else to the program running inside them. Compared in
 * lower case against both the window's class and its instance name.
 */
const TERMINAL_WM_CLASSES: ReadonlySet<string> = new Set([
    'alacritty',
    'blackbox',
    'com.gexperts.tilix',
    'com.mitchellh.ghostty',
    'com.raggesilver.blackbox',
    'footclient',
    'foot',
    'ghostty',
    'gnome-terminal-server',
    'kgx',
    'kitty',
    'konsole',
    'org.gnome.console',
    'org.gnome.ptyxis',
    'org.gnome.terminal',
    'org.kde.konsole',
    'org.wezfurlong.wezterm',
    'ptyxis',
    'terminator',
    'tilix',
    'xfce4-terminal',
]);

/**
 * Time for the popup's keyboard grab to be released and focus to return to
 * the window before the paste keystroke is sent.
 */
const PASTE_DELAY_MS = 120;

export function isTerminal(window: Meta.Window): boolean {
    return [window.get_wm_class(), window.get_wm_class_instance()]
        .some(name => name !== null && TERMINAL_WM_CLASSES.has(name.toLowerCase()));
}

/** Puts text on the clipboard and, optionally, pastes it into the focused window. */
export class Paster {
    #keyboard: Clutter.VirtualInputDevice | null;
    #timeoutId = 0;

    constructor() {
        const seat = Clutter.get_default_backend().get_default_seat();
        this.#keyboard = seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
    }

    copy(text: string): void {
        const clipboard = St.Clipboard.get_default();
        clipboard.set_text(St.ClipboardType.CLIPBOARD, text);
    }

    /**
     * Sends the paste shortcut to `target` once it has focus again.
     * Does nothing if another window gets focus first, so text is never typed
     * somewhere the user did not choose.
     */
    pasteInto(target: Meta.Window | null): void {
        if (!target || Main.overview.visible)
            return;

        this.#cancelPending();
        this.#timeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, PASTE_DELAY_MS, () => {
            this.#timeoutId = 0;
            if (this.#keyboard && global.display.focus_window === target)
                this.#sendPasteShortcut(isTerminal(target));
            return GLib.SOURCE_REMOVE;
        });
    }

    destroy(): void {
        this.#cancelPending();
        this.#keyboard = null;
    }

    #sendPasteShortcut(terminal: boolean): void {
        const keys = terminal
            ? [Clutter.KEY_Control_L, Clutter.KEY_Shift_L, Clutter.KEY_v]
            : [Clutter.KEY_Control_L, Clutter.KEY_v];
        for (const key of keys)
            this.#notify(key, Clutter.KeyState.PRESSED);
        for (const key of [...keys].reverse())
            this.#notify(key, Clutter.KeyState.RELEASED);
    }

    #notify(keyval: number, state: Clutter.KeyState): void {
        this.#keyboard?.notify_keyval(GLib.get_monotonic_time(), keyval, state);
    }

    #cancelPending(): void {
        if (this.#timeoutId) {
            GLib.source_remove(this.#timeoutId);
            this.#timeoutId = 0;
        }
    }
}
