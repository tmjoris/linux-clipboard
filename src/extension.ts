// SPDX-License-Identifier: GPL-3.0-or-later

import type Gio from 'gi://Gio';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {ClipboardWatcher} from './clipboardWatcher.js';
import {ClipHistory} from './history.js';
import {Paster} from './paster.js';
import {ClipPopup} from './popup.js';

const SHORTCUT_KEY = 'toggle-shortcut';

/**
 * Whether the lock screen is showing. GNOME Shell sets `isLocked` on its
 * session mode, but the published types only list fields that every mode
 * defines, and this one is set only by some.
 */
function isScreenLocked(): boolean {
    return (Main.sessionMode as unknown as {isLocked?: boolean}).isLocked === true;
}

export default class ClipshelfExtension extends Extension {
    #settings: Gio.Settings | null = null;
    #watcher: ClipboardWatcher | null = null;
    #paster: Paster | null = null;
    #popup: ClipPopup | null = null;
    #settingsChangedId = 0;
    #sessionUpdatedId = 0;

    override enable(): void {
        const settings = this.getSettings();
        const history = new ClipHistory({maxItems: settings.get_int('history-size')});
        const paster = new Paster();
        const isPaused = () => settings.get_boolean('paused');

        // Nothing is recorded while the screen is locked (see "session-modes"
        // in metadata.json for why the extension stays enabled then).
        this.#watcher = new ClipboardWatcher(
            text => history.add(text),
            () => isPaused() || isScreenLocked());

        this.#popup = new ClipPopup(history, {
            isPaused,
            onActivate: (item, target) => {
                paster.copy(item.text);
                if (settings.get_boolean('auto-paste'))
                    paster.pasteInto(target);
            },
        });

        this.#settingsChangedId = settings.connect('changed::history-size',
            () => history.setMaxItems(settings.get_int('history-size')));

        this.#sessionUpdatedId = Main.sessionMode.connect('updated', () => {
            if (isScreenLocked())
                this.#popup?.close();
        });

        // Only in the normal desktop and the overview; never on the lock screen.
        Main.wm.addKeybinding(SHORTCUT_KEY, settings,
            Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
            Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW,
            () => this.#popup?.toggle());

        this.#watcher.start();
        this.#settings = settings;
        this.#paster = paster;
    }

    override disable(): void {
        Main.wm.removeKeybinding(SHORTCUT_KEY);

        if (this.#sessionUpdatedId)
            Main.sessionMode.disconnect(this.#sessionUpdatedId);
        if (this.#settingsChangedId)
            this.#settings?.disconnect(this.#settingsChangedId);
        this.#sessionUpdatedId = 0;
        this.#settingsChangedId = 0;

        this.#watcher?.stop();
        this.#popup?.destroy();
        this.#paster?.destroy();

        // Dropping these references frees the history; it is never saved.
        this.#watcher = null;
        this.#popup = null;
        this.#paster = null;
        this.#settings = null;
    }
}
