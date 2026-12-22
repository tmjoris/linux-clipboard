/*
 * This file is part of Linux Clipboard.
 *
 * Records the clipboard and opens the clipboard panel on Super+V. GNOME binds Super+V to the
 * notification list, so that binding is moved off Super+V while the
 * extension is on (Super+M still opens notifications) and put back on disable.
 */

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import {ClipboardPanel} from './panel.js';
import {Paster} from './paste.js';
import {Store} from './store.js';
import {ClipboardWatcher} from './watcher.js';

const ACCELERATOR = '<Super>v';
const isSuperV = k => k.toLowerCase() === ACCELERATOR.toLowerCase();
const SHELL_KEYS = 'org.gnome.shell.keybindings';
const TRAY_KEY = 'toggle-message-tray';

export default class LinuxClipboardExtension extends Extension {
    enable() {
        this._store = new Store();
        this._watcher = new ClipboardWatcher(this._store);
        this._paster = new Paster();
        this._panel = new ClipboardPanel(this._store, this._paster);

        this._freeSuperV();
        this._acceleratorId = global.display.connect('accelerator-activated', (_d, action) => {
            if (action === this._action)
                this._panel.toggle();
        });
        // Freeing Super+V from the notification list takes effect a moment
        // later, so keep trying for a couple of seconds.
        this._action = Meta.KeyBindingAction.NONE;
        let tries = 0;
        this._grabId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 100, () => {
            this._action = global.display.grab_accelerator(ACCELERATOR, Meta.KeyBindingFlags.NONE);
            if (this._action !== Meta.KeyBindingAction.NONE) {
                const name = Meta.external_binding_name_for_action(this._action);
                Main.wm.allowKeybinding(name, Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW);
            } else if (++tries < 20) {
                return GLib.SOURCE_CONTINUE;
            } else {
                console.warn('Linux Clipboard: could not grab Super+V, another shortcut uses it');
            }
            this._grabId = 0;
            return GLib.SOURCE_REMOVE;
        });
    }

    disable() {
        if (this._grabId)
            GLib.source_remove(this._grabId);
        this._grabId = 0;
        if (this._acceleratorId)
            global.display.disconnect(this._acceleratorId);
        this._acceleratorId = 0;
        if (this._action && this._action !== Meta.KeyBindingAction.NONE) {
            Main.wm.allowKeybinding(Meta.external_binding_name_for_action(this._action), Shell.ActionMode.NONE);
            global.display.ungrab_accelerator(this._action);
        }
        this._action = 0;

        this._watcher?.destroy();
        this._watcher = null;
        this._panel?.destroy();
        this._panel = null;
        this._paster?.destroy();
        this._paster = null;
        this._restoreSuperV();
        this._store = null;
    }

    _freeSuperV() {
        const settings = new Gio.Settings({schema_id: SHELL_KEYS});
        const keys = settings.get_strv(TRAY_KEY);
        const kept = keys.filter(k => !isSuperV(k));
        if (kept.length !== keys.length) {
            settings.set_strv(TRAY_KEY, kept);
            this._store.removedSuperV = true;
            this._store.save();
        }
    }

    _restoreSuperV() {
        if (!this._store?.removedSuperV)
            return;
        const settings = new Gio.Settings({schema_id: SHELL_KEYS});
        const keys = settings.get_strv(TRAY_KEY);
        if (!keys.some(isSuperV))
            settings.set_strv(TRAY_KEY, [ACCELERATOR, ...keys]);
        this._store.removedSuperV = false;
        this._store.save();
    }
}
