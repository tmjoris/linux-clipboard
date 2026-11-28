// SPDX-License-Identifier: GPL-3.0-or-later

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences, gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

export default class ClipshelfPreferences extends ExtensionPreferences {
    override fillPreferencesWindow(window: Adw.PreferencesWindow): Promise<void> {
        const settings = this.getSettings();

        const page = new Adw.PreferencesPage({
            title: _('General'),
            icon_name: 'edit-paste-symbolic',
        });
        window.add(page);

        // --- Behaviour ---
        const behaviour = new Adw.PreferencesGroup({title: _('Behaviour')});
        page.add(behaviour);

        const shortcut = settings.get_strv('toggle-shortcut')[0] ?? '';
        const shortcutRow = new Adw.ActionRow({
            title: _('Open clipboard history'),
            subtitle: _('Shortcut editing is coming in a later version'),
        });
        shortcutRow.add_suffix(new Gtk.ShortcutLabel({
            accelerator: shortcut,
            disabled_text: _('Disabled'),
            valign: Gtk.Align.CENTER,
        }));
        behaviour.add(shortcutRow);

        const autoPasteRow = new Adw.SwitchRow({
            title: _('Paste automatically'),
            subtitle: _('Paste the chosen item into the window you were using, not just copy it'),
        });
        settings.bind('auto-paste', autoPasteRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        behaviour.add(autoPasteRow);

        // --- Privacy ---
        const privacy = new Adw.PreferencesGroup({
            title: _('Privacy'),
            description: _('History is kept in memory only and is never written to disk. ' +
                'Copies that password managers mark as secret are never saved.'),
        });
        page.add(privacy);

        const pausedRow = new Adw.SwitchRow({
            title: _('Private mode'),
            subtitle: _('Stop saving new copies until this is turned off'),
        });
        settings.bind('paused', pausedRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        privacy.add(pausedRow);

        const sizeRow = new Adw.SpinRow({
            title: _('History size'),
            subtitle: _('Unpinned items to keep. Pinned items are always kept.'),
            adjustment: new Gtk.Adjustment({lower: 5, upper: 500, step_increment: 5, page_increment: 25}),
        });
        settings.bind('history-size', sizeRow, 'value', Gio.SettingsBindFlags.DEFAULT);
        privacy.add(sizeRow);

        return Promise.resolve();
    }
}
