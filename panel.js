/*
 * This file is part of GPaste Panel, a fork of GPaste.
 *
 * The Super+V popup: a floating panel with tabs (recent, emoji, kaomoji,
 * symbols, clipboard) and a clipboard history of text and image cards.
 */

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {ensureActorVisibleInScrollView} from 'resource:///org/gnome/shell/misc/animationUtils.js';

import Clutter from 'gi://Clutter';
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import GPaste from 'gi://GPaste?version=2';
import Graphene from 'gi://Graphene';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';

import {KAOMOJI, SYMBOLS} from './data.js';

const MAX_ITEMS = 25;            // Windows keeps 25 entries
const TEXT_PREVIEW_CHARS = 280;
const TEXT_PREVIEW_LINES = 4;
const IMAGE_MAX_HEIGHT = 150;

const EMOJI_SECTIONS = [
    {first: 'grinning face', label: 'Smileys'},
    {first: 'selfie', label: 'People'},
    {first: 'monkey face', label: 'Animals and nature'},
    {first: 'grapes', label: 'Food and drink'},
    {first: 'globe showing Europe-Africa', label: 'Travel and places'},
    {first: 'jack-o-lantern', label: 'Activities'},
    {first: 'muted speaker', label: 'Objects'},
    {first: 'ATM sign', label: 'Symbols'},
    {first: 'chequered flag', label: 'Flags'},
];

function scrollViewSetChild(view, child) {
    if ('child' in view)
        view.child = child;
    else
        view.add_actor(child);
}

function iconButton(iconName, styleClass, accessibleName) {
    const button = new St.Button({
        style_class: styleClass,
        can_focus: true,
        accessible_name: accessibleName,
        child: new St.Icon({icon_name: iconName, style_class: `${styleClass}-icon`}),
    });
    return button;
}

function textPreview(text) {
    let t = text.length > TEXT_PREVIEW_CHARS ? `${text.slice(0, TEXT_PREVIEW_CHARS)}…` : text;
    const lines = t.split('\n');
    if (lines.length > TEXT_PREVIEW_LINES)
        t = `${lines.slice(0, TEXT_PREVIEW_LINES).join('\n')}…`;
    return t.replace(/\t/g, '    ');
}

/* One clipboard entry: text, image, file list or password. */
const Card = GObject.registerClass({
    Signals: {
        'activate': {},
        'pin-toggled': {},
        'delete': {},
    },
}, class Card extends St.Button {
    _init(entry) {
        super._init({
            style_class: 'gpp-card',
            can_focus: true,
            x_expand: true,
            accessible_name: entry.kind === 'Image' ? 'Image' : entry.value.slice(0, 80),
        });
        this.entry = entry;

        const row = new St.BoxLayout({x_expand: true});
        this.set_child(row);

        this._content = new St.Bin({style_class: 'gpp-card-content', x_expand: true, x_align: Clutter.ActorAlign.START, y_align: Clutter.ActorAlign.START});
        row.add_child(this._content);
        this._fillContent();

        const side = new St.BoxLayout({vertical: true, style_class: 'gpp-card-side'});
        this._more = iconButton('view-more-horizontal-symbolic', 'gpp-small-button', 'See more');
        this._more.connect('clicked', () => this.toggleActions());
        side.add_child(this._more);
        side.add_child(new St.Widget({y_expand: true}));
        this._pin = iconButton('view-pin-symbolic', 'gpp-small-button', 'Pin');
        this._pin.connect('clicked', () => this.emit('pin-toggled'));
        side.add_child(this._pin);
        row.add_child(side);

        // Revealed by "…": delete (and paste as plain text, which is what every
        // paste is here, since GPaste stores text without formatting).
        this._actions = new St.BoxLayout({style_class: 'gpp-card-actions', visible: false});
        const del = iconButton('user-trash-symbolic', 'gpp-action-button', 'Delete');
        del.connect('clicked', () => this.emit('delete'));
        this._actions.add_child(del);
        row.add_child(this._actions);

        this.setPinned(entry.pinned);
        this.connect('clicked', () => this._onClicked());
    }

    _fillContent() {
        const {kind, value} = this.entry;
        if (kind === 'Image') {
            this._content.set_child(this._imageActor(value));
            return;
        }
        let text = value;
        let style = 'gpp-card-text';
        if (kind === 'Password') {
            text = '••••••••';
        } else if (kind === 'Uris') {
            text = value.split('\n').filter(Boolean)
                .map(u => `📄 ${GLib.path_get_basename(u.replace(/^file:\/\//, ''))}`).join('\n');
        } else if (/^\s*$/.test(value)) {
            text = `(${value.length} blank characters)`;
            style += ' gpp-dim';
        }
        const label = new St.Label({text: textPreview(text), style_class: style});
        label.clutter_text.set_line_wrap(true);
        label.clutter_text.set_line_wrap_mode(Pango.WrapMode.WORD_CHAR);
        label.clutter_text.set_ellipsize(Pango.EllipsizeMode.END);
        this._content.set_child(label);
    }

    _imageActor(path) {
        const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        let width = 280, height = IMAGE_MAX_HEIGHT;
        try {
            const [, w, h] = GdkPixbuf.Pixbuf.get_file_info(path);
            if (w > 0 && h > 0) {
                const ratio = Math.min(280 / w, IMAGE_MAX_HEIGHT / h, 1);
                width = Math.max(1, Math.round(w * ratio));
                height = Math.max(1, Math.round(h * ratio));
            }
        } catch (e) {
            // fall back to the box size
        }
        const actor = St.TextureCache.get_default().load_file_async(
            Gio.File.new_for_path(path), width, height, scale, 1);
        const frame = new St.Bin({style_class: 'gpp-card-image', child: actor});
        return frame;
    }

    setPinned(pinned) {
        this.entry.pinned = pinned;
        if (pinned) {
            this._pin.add_style_pseudo_class('checked');
            this._pin.accessible_name = 'Unpin';
        } else {
            this._pin.remove_style_pseudo_class('checked');
            this._pin.accessible_name = 'Pin';
        }
    }

    toggleActions(show = !this._actions.visible) {
        this._actions.visible = show;
        this._content.opacity = show ? 110 : 255;
        if (show)
            this._actions.get_first_child().grab_key_focus();
    }

    _onClicked() {
        if (this._actions.visible) {
            this.toggleActions(false);
            return;
        }
        this.emit('activate');
    }

    vfunc_key_press_event(event) {
        const sym = event.get_key_symbol();
        if (sym === Clutter.KEY_Delete || sym === Clutter.KEY_KP_Delete) {
            this.emit('delete');
            return Clutter.EVENT_STOP;
        }
        if (sym === Clutter.KEY_p && (event.get_state() & Clutter.ModifierType.CONTROL_MASK)) {
            this.emit('pin-toggled');
            return Clutter.EVENT_STOP;
        }
        return super.vfunc_key_press_event(event);
    }
});

export const ClipboardPanel = GObject.registerClass({
}, class ClipboardPanel extends St.Widget {
    _init(store, paster) {
        super._init({
            reactive: true,
            visible: false,
            x: 0,
            y: 0,
        });
        this._store = store;
        this._paster = paster;
        this._client = null;
        this._grab = null;
        this._targetWindow = null;
        this._tab = 'clipboard';
        this._history = [];
        this._emojiLoaded = false;
        this._drag = null;

        this.add_constraint(new Clutter.BindConstraint({source: global.stage, coordinate: Clutter.BindCoordinate.ALL}));
        Main.layoutManager.addTopChrome(this);

        this._interfaceSettings = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        this._schemeId = this._interfaceSettings.connect('changed::color-scheme', () => this._syncScheme());

        this._buildUi();
        this._syncScheme();

        this.connect('button-press-event', (_a, event) => this._onBackdropPress(event));
        this.connect('motion-event', (_a, event) => this._onMotion(event));
        this.connect('button-release-event', () => {
            this._drag = null;
            return Clutter.EVENT_PROPAGATE;
        });
        this.connect('key-press-event', (_a, event) => this._onKeyPress(event));

        this._connectClient();
    }

    /* ---- daemon ---- */

    // Connect to the GPaste daemon (D-Bus starts it if needed). Called again
    // on demand if it was not reachable at login.
    _connectClient() {
        if (this._connecting)
            return this._connecting;
        this._connecting = new Promise(resolve => {
            GPaste.Client.new((_obj, result) => {
                this._connecting = null;
                try {
                    this._client = GPaste.Client.new_finish(result);
                } catch (e) {
                    logError(e, 'GPaste Panel: GPaste daemon not reachable');
                    this._client = null;
                    resolve(false);
                    return;
                }
                this._updateId = this._client.connect('update', () => {
                    if (this.visible && this._tab === 'clipboard')
                        this._refreshHistory();
                });
                // Images are off by default in GPaste; this panel is about images too.
                try {
                    const s = new Gio.Settings({schema_id: 'org.gnome.GPaste'});
                    if (!s.get_boolean('images-support'))
                        s.set_boolean('images-support', true);
                } catch (e) {
                    logError(e, 'GPaste Panel: could not enable image support');
                }
                resolve(true);
            });
        });
        return this._connecting;
    }

    _call(method, ...args) {
        return new Promise((resolve, reject) => {
            this._client[method](...args, (client, result) => {
                try {
                    resolve(client[`${method}_finish`](result));
                } catch (e) {
                    reject(e);
                }
            });
        });
    }

    async _loadHistory() {
        if (!this._client)
            await this._connectClient();
        if (!this._client)
            return null;
        const items = (await this._call('get_raw_history')).slice(0, MAX_ITEMS);
        const kinds = await Promise.all(items.map(i =>
            this._call('get_element_kind', i.get_uuid()).catch(() => GPaste.ItemKind.TEXT)));
        const kindName = {
            [GPaste.ItemKind.TEXT]: 'Text',
            [GPaste.ItemKind.URIS]: 'Uris',
            [GPaste.ItemKind.IMAGE]: 'Image',
            [GPaste.ItemKind.PASSWORD]: 'Password',
        };
        const entries = items.map((item, n) => {
            const kind = kindName[kinds[n]] ?? 'Text';
            const value = item.get_value();
            return {uuid: item.get_uuid(), kind, value, pinned: !!this._store.findPinned(kind, value)};
        });
        // Pinned items that GPaste no longer has (cleared, or pushed out of its history).
        const seen = new Set(entries.map(e => `${e.kind}:${e.kind === 'Image' ? GLib.path_get_basename(e.value) : e.value}`));
        for (const p of this._store.pinned) {
            const key = `${p.kind}:${p.kind === 'Image' ? GLib.path_get_basename(p.value) : p.value}`;
            if (!seen.has(key))
                entries.push({uuid: null, kind: p.kind, value: p.value, pinned: true});
        }
        return entries;
    }

    /* ---- UI ---- */

    _buildUi() {
        this._panel = new St.BoxLayout({style_class: 'gpp-panel', vertical: true, reactive: true});
        this.add_child(this._panel);

        // Title bar: drag handle in the middle, close button on the right.
        const titleBar = new St.BoxLayout({style_class: 'gpp-titlebar', x_expand: true, reactive: true});
        titleBar.add_child(new St.Widget({style_class: 'gpp-titlebar-spacer'}));
        this._handle = new St.Widget({style_class: 'gpp-handle', y_align: Clutter.ActorAlign.CENTER});
        titleBar.add_child(new St.Bin({child: this._handle, x_expand: true, x_align: Clutter.ActorAlign.CENTER}));
        const close = iconButton('window-close-symbolic', 'gpp-close-button', 'Close');
        close.y_align = Clutter.ActorAlign.CENTER;
        close.connect('clicked', () => this.close());
        titleBar.add_child(close);
        titleBar.connect('button-press-event', (_a, event) => {
            if (event.get_button() !== Clutter.BUTTON_PRIMARY)
                return Clutter.EVENT_PROPAGATE;
            const [x, y] = event.get_coords();
            this._drag = {dx: x - this._panel.x, dy: y - this._panel.y};
            return Clutter.EVENT_STOP;
        });
        this._panel.add_child(titleBar);

        // Search, shown on the emoji, kaomoji and symbol tabs.
        this._search = new St.Entry({style_class: 'gpp-search', hint_text: 'Search', can_focus: true, x_expand: true});
        this._search.set_primary_icon(new St.Icon({icon_name: 'edit-find-symbolic', style_class: 'gpp-search-icon'}));
        this._search.clutter_text.connect('text-changed', () => this._applySearch());
        this._panel.add_child(this._search);

        // Tabs
        this._tabBar = new St.BoxLayout({style_class: 'gpp-tabs'});
        this._tabButtons = {};
        const tabs = [
            ['recent', 'emblem-favorite-symbolic', null, 'Most recently used'],
            ['emoji', 'face-smile-symbolic', null, 'Emoji'],
            ['kaomoji', null, ';-)', 'Kaomoji'],
            ['symbols', null, 'Ω', 'Symbols'],
            ['clipboard', 'edit-paste-symbolic', null, 'Clipboard history'],
        ];
        for (const [id, icon, text, name] of tabs) {
            const inner = new St.BoxLayout({vertical: true});
            inner.add_child(icon
                ? new St.Icon({icon_name: icon, style_class: 'gpp-tab-icon'})
                : new St.Label({text, style_class: 'gpp-tab-label'}));
            inner.add_child(new St.Widget({style_class: 'gpp-tab-underline', x_align: Clutter.ActorAlign.CENTER}));
            const button = new St.Button({style_class: 'gpp-tab', can_focus: true, accessible_name: name, child: inner});
            button.connect('clicked', () => this._setTab(id));
            this._tabBar.add_child(button);
            this._tabButtons[id] = button;
        }
        this._panel.add_child(this._tabBar);

        // Clipboard header: "Clipboard" and "Clear all"
        this._clipHeader = new St.BoxLayout({style_class: 'gpp-section-header'});
        this._clipHeader.add_child(new St.Label({text: 'Clipboard', style_class: 'gpp-section-title', x_expand: true, y_align: Clutter.ActorAlign.CENTER}));
        this._clearAll = new St.Button({label: 'Clear all', style_class: 'gpp-clear-button', can_focus: true});
        this._clearAll.connect('clicked', () => this._clearHistory());
        this._clipHeader.add_child(this._clearAll);
        this._panel.add_child(this._clipHeader);

        this._scroll = new St.ScrollView({
            style_class: 'gpp-scroll',
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
            overlay_scrollbars: true,
            x_expand: true,
            y_expand: true,
        });
        this._list = new St.BoxLayout({vertical: true, style_class: 'gpp-list', x_expand: true});
        scrollViewSetChild(this._scroll, this._list);
        this._panel.add_child(this._scroll);
    }

    _syncScheme() {
        const dark = this._interfaceSettings.get_string('color-scheme') === 'prefer-dark';
        if (dark)
            this._panel.add_style_class_name('gpp-dark');
        else
            this._panel.remove_style_class_name('gpp-dark');
    }

    _setTab(id) {
        this._tab = id;
        for (const [tab, button] of Object.entries(this._tabButtons)) {
            if (tab === id)
                button.add_style_pseudo_class('checked');
            else
                button.remove_style_pseudo_class('checked');
        }
        const isClip = id === 'clipboard';
        this._clipHeader.visible = isClip;
        this._search.visible = !isClip && id !== 'recent';
        this._search.set_text('');
        if (this._searchId)
            GLib.source_remove(this._searchId);
        this._searchId = 0;
        this._list.destroy_all_children();
        this._scroll.vadjustment.value = 0;
        if (isClip)
            this._refreshHistory();
        else if (id === 'emoji')
            this._showEmoji();
        else if (id === 'kaomoji')
            this._showGroups(KAOMOJI, 'gpp-kaomoji');
        else if (id === 'symbols')
            this._showGroups(SYMBOLS, 'gpp-symbol');
        else
            this._showRecent();
    }

    async _refreshHistory() {
        const token = this._refreshToken = (this._refreshToken ?? 0) + 1;
        let entries;
        try {
            entries = await this._loadHistory();
        } catch (e) {
            logError(e, 'GPaste Panel: could not read history');
            entries = null;
        }
        if (token !== this._refreshToken || this._tab !== 'clipboard')
            return;

        const focused = global.stage.get_key_focus();
        const hadFocusIndex = this._list.get_children().indexOf(focused);
        this._list.destroy_all_children();
        this._history = entries ?? [];

        if (entries === null) {
            this._showMessage('GPaste is not running', 'Install it with: sudo apt install gpaste-2');
            return;
        }
        if (entries.length === 0) {
            this._showMessage('Nothing here yet', 'Copy text, a picture or a screenshot and it will show up here.');
            return;
        }
        for (const entry of entries) {
            const card = new Card(entry);
            card.connect('activate', () => this._activate(entry));
            card.connect('pin-toggled', () => this._togglePin(card));
            card.connect('delete', () => this._delete(entry));
            this._list.add_child(card);
        }
        const cards = this._list.get_children();
        const index = Math.min(Math.max(hadFocusIndex, 0), cards.length - 1);
        cards[index]?.grab_key_focus();
    }

    _showMessage(title, body) {
        const box = new St.BoxLayout({vertical: true, style_class: 'gpp-empty', x_expand: true});
        box.add_child(new St.Label({text: title, style_class: 'gpp-empty-title'}));
        const label = new St.Label({text: body, style_class: 'gpp-empty-body'});
        label.clutter_text.set_line_wrap(true);
        box.add_child(label);
        this._list.add_child(box);
    }

    /* ---- emoji, kaomoji, symbols ---- */

    _loadEmoji() {
        if (this._emoji)
            return this._emoji;
        const file = Gio.File.new_for_uri('resource:///org/gnome/shell/osk-layouts/emoji.json');
        const [, contents] = file.load_contents(null);
        const all = JSON.parse(new TextDecoder().decode(contents));
        const groups = [];
        let current = null;
        for (const e of all) {
            const section = EMOJI_SECTIONS.find(s => s.first === e.name);
            if (section || !current) {
                current = {label: section?.label ?? 'Smileys', items: []};
                groups.push(current);
            }
            if (!e.name.includes('skin tone'))
                current.items.push({text: e.char, name: e.name});
        }
        this._emoji = groups;
        return groups;
    }

    _showEmoji() {
        const groups = this._loadEmoji().map(g => [g.label, g.items]);
        this._showGroups(groups, 'gpp-emoji');
    }

    _showRecent() {
        if (this._store.recent.length === 0) {
            this._showMessage('No recent picks', 'Emoji, kaomoji and symbols you use show up here.');
            return;
        }
        this._showGroups([['Most recently used', this._store.recent]], 'gpp-recent');
    }

    // groups: [label, [string | {text, name}]]. Kept so search can re-render.
    _showGroups(groups, styleClass) {
        this._groups = groups;
        this._groupStyle = styleClass;
        this._renderGroups('');
    }

    // Lay items out in fixed rows. (Clutter.FlowLayout under-reports its
    // height inside a scrolled St.BoxLayout, so rows would overlap.)
    _renderGroups(query) {
        this._list.destroy_all_children();
        const styleClass = this._groupStyle;
        const fixed = styleClass === 'gpp-emoji' || styleClass === 'gpp-symbol';
        const PER_ROW = 8;
        const ROW_WIDTH = 318;
        let first = null;

        for (const [label, items] of this._groups) {
            const matches = items.filter(item => {
                const name = typeof item === 'string' ? item : item.name;
                return !query || name.toLowerCase().includes(query) || label.toLowerCase().includes(query);
            });
            if (matches.length === 0)
                continue;
            this._list.add_child(new St.Label({text: label, style_class: 'gpp-group-title'}));
            const grid = new St.BoxLayout({vertical: true, style_class: 'gpp-grid', x_expand: true});
            let row = null, used = 0;
            for (const item of matches) {
                const text = typeof item === 'string' ? item : item.text;
                const name = typeof item === 'string' ? item : item.name;
                const isEmoji = styleClass === 'gpp-emoji' ||
                    (styleClass === 'gpp-recent' && /\p{Extended_Pictographic}/u.test(text));
                const cls = isEmoji ? 'gpp-emoji' : styleClass;
                // Estimated width: wide (CJK, full-width) characters count double.
                const width = fixed || isEmoji ? ROW_WIDTH / PER_ROW
                    : 26 + [...text].reduce((w, c) => w + (c.codePointAt(0) > 0x2e80 ? 13 : 7.5), 0);
                if (!row || used + width > ROW_WIDTH) {
                    row = new St.BoxLayout({style_class: 'gpp-row'});
                    grid.add_child(row);
                    used = 0;
                }
                used += width;
                const button = new St.Button({
                    label: text,
                    style_class: `gpp-pick ${cls}`,
                    can_focus: true,
                    accessible_name: name,
                });
                button.connect('clicked', () => this._insert(text));
                row.add_child(button);
                first ??= button;
            }
            this._list.add_child(grid);
        }
        if (!first)
            this._showMessage('No results', 'Try a different word.');
        else if (!this._search.clutter_text.has_key_focus())
            first.grab_key_focus();
    }

    _applySearch() {
        if (this._tab === 'clipboard' || this._tab === 'recent' || !this._groups)
            return;
        if (this._searchId)
            GLib.source_remove(this._searchId);
        this._searchId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 120, () => {
            this._searchId = 0;
            this._renderGroups(this._search.get_text().trim().toLowerCase());
            this._scroll.vadjustment.value = 0;
            return GLib.SOURCE_REMOVE;
        });
    }

    _insert(text) {
        this._store.addRecent(text);
        const window = this._targetWindow;
        this.close();
        this._paster.insert(window, text);
    }

    /* ---- clipboard actions ---- */

    _activate(entry) {
        const window = this._targetWindow;
        try {
            if (entry.kind === 'Image') {
                this._paster.setImage(entry.value);
            } else if (entry.kind === 'Uris' && entry.uuid && this._client) {
                // GPaste knows how to offer a file list to file managers.
                this._client.select(entry.uuid, null);
            } else {
                this._paster.setText(entry.value);
            }
        } catch (e) {
            logError(e, 'GPaste Panel: could not set clipboard');
            return;
        }
        this.close();
        this._paster.paste(window, entry.kind === 'Uris' ? 250 : 120);
    }

    _togglePin(card) {
        const {kind, value} = card.entry;
        if (card.entry.pinned)
            this._store.unpin(kind, value);
        else
            this._store.pin(kind, value);
        card.setPinned(!!this._store.findPinned(kind, value));
    }

    async _delete(entry) {
        if (entry.pinned)
            this._store.unpin(entry.kind, entry.value);
        if (entry.uuid && this._client) {
            try {
                await this._call('delete', entry.uuid);
            } catch (e) {
                logError(e, 'GPaste Panel: delete failed');
            }
        }
        this._refreshHistory();
    }

    async _clearHistory() {
        // Like Windows: everything goes except pinned items.
        if (!this._client)
            return;
        try {
            const name = await this._call('get_history_name');
            await this._call('empty_history', name);
        } catch (e) {
            logError(e, 'GPaste Panel: clear failed');
        }
        this._refreshHistory();
    }

    /* ---- open, close, position ---- */

    toggle() {
        if (this.visible)
            this.close();
        else
            this.open();
    }

    open() {
        if (this.visible)
            return;
        this._targetWindow = global.display.focus_window;
        const anchor = this._anchorPoint();

        this.visible = true;
        Main.layoutManager.uiGroup.set_child_above_sibling(this, null);
        this._grab = Main.pushModal(this, {actionMode: Shell.ActionMode.POPUP});
        // GNOME 46–49 can refuse the keyboard (another grab is active); GNOME 50
        // dropped get_seat_state() and its own popups no longer check.
        const seatState = this._grab.get_seat_state?.();
        if (seatState !== undefined && (seatState & Clutter.GrabState.KEYBOARD) === 0) {
            Main.popModal(this._grab);
            this._grab = null;
            this.visible = false;
            return;
        }

        this._setTab('clipboard');
        this._place(anchor);
        this._panel.opacity = 0;
        this._panel.translation_y = 8;
        this._panel.ease({opacity: 255, translation_y: 0, duration: 150, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
    }

    close() {
        if (!this.visible)
            return;
        if (this._grab) {
            Main.popModal(this._grab);
            this._grab = null;
        }
        this._drag = null;
        this.visible = false;
        if (this._searchId)
            GLib.source_remove(this._searchId);
        this._searchId = 0;
        this._list.destroy_all_children();
    }

    // Where to show the panel: under the text cursor when the app reports it,
    // otherwise at the mouse pointer.
    _anchorPoint() {
        const im = Main.inputMethod;
        const r = im?.currentFocus ? im._cursorRect : null;
        const frame = this._targetWindow?.get_frame_rect();
        // The reported caret can be stale (it only updates while IBus runs),
        // so trust it only when it lies inside the focused window.
        if (r && frame && (r.x || r.y) &&
            r.x >= frame.x && r.x <= frame.x + frame.width &&
            r.y >= frame.y && r.y <= frame.y + frame.height)
            return {x: r.x, y: r.y + r.height, above: r.y};
        const [x, y] = global.get_pointer();
        return {x, y, above: y};
    }

    _place(anchor) {
        const monitors = Main.layoutManager.monitors;
        let index = monitors.findIndex(m => anchor.x >= m.x && anchor.x < m.x + m.width &&
            anchor.y >= m.y && anchor.y < m.y + m.height);
        if (index < 0)
            index = Main.layoutManager.primaryIndex;
        const area = Main.layoutManager.getWorkAreaForMonitor(index);
        const [, w] = this._panel.get_preferred_width(-1);
        const [, h] = this._panel.get_preferred_height(w);
        const gap = 6 * St.ThemeContext.get_for_stage(global.stage).scale_factor;

        let x = anchor.x - Math.round(w / 3);
        let y = anchor.y + gap;
        if (y + h > area.y + area.height)
            y = anchor.above - gap - h;
        x = Math.max(area.x + gap, Math.min(x, area.x + area.width - w - gap));
        y = Math.max(area.y + gap, Math.min(y, area.y + area.height - h - gap));
        this._panel.set_position(Math.round(x), Math.round(y));
    }

    _onBackdropPress(event) {
        const [x, y] = event.get_coords();
        const box = this._panel.get_transformed_extents();
        if (!box.contains_point(new Graphene.Point({x, y}))) {
            this.close();
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    }

    _onMotion(event) {
        if (!this._drag)
            return Clutter.EVENT_PROPAGATE;
        const [x, y] = event.get_coords();
        this._panel.set_position(Math.round(x - this._drag.dx), Math.round(y - this._drag.dy));
        return Clutter.EVENT_STOP;
    }

    _onKeyPress(event) {
        const sym = event.get_key_symbol();
        const focus = global.stage.get_key_focus();
        const super_ = event.get_state() & (Clutter.ModifierType.SUPER_MASK | Clutter.ModifierType.MOD4_MASK);
        if (sym === Clutter.KEY_Escape || ((sym === Clutter.KEY_v || sym === Clutter.KEY_V) && super_)) {
            if (focus instanceof Card && focus._actions.visible) {
                focus.toggleActions(false);
                return Clutter.EVENT_STOP;
            }
            this.close();
            return Clutter.EVENT_STOP;
        }
        const dir = {
            [Clutter.KEY_Up]: St.DirectionType.UP,
            [Clutter.KEY_Down]: St.DirectionType.DOWN,
            [Clutter.KEY_Left]: St.DirectionType.LEFT,
            [Clutter.KEY_Right]: St.DirectionType.RIGHT,
            [Clutter.KEY_Tab]: St.DirectionType.TAB_FORWARD,
            [Clutter.KEY_ISO_Left_Tab]: St.DirectionType.TAB_BACKWARD,
        }[sym];
        if (dir !== undefined) {
            if (focus === this._search.clutter_text && (sym === Clutter.KEY_Left || sym === Clutter.KEY_Right))
                return Clutter.EVENT_PROPAGATE;
            const root = this._panel;
            if (!focus || !root.contains(focus)) {
                this._list.get_first_child()?.grab_key_focus();
            } else {
                root.navigate_focus(focus, dir, false);
            }
            const now = global.stage.get_key_focus();
            if (now && this._list.contains(now))
                ensureActorVisibleInScrollView(this._scroll, now);
            return Clutter.EVENT_STOP;
        }
        // Typing on a grid tab goes to the search box.
        if (this._search.visible && focus !== this._search.clutter_text) {
            const ch = event.get_key_unicode();
            if (ch && ch >= ' ' && !(event.get_state() & Clutter.ModifierType.CONTROL_MASK)) {
                this._search.grab_key_focus();
                this._search.clutter_text.insert_text(ch, -1);
                return Clutter.EVENT_STOP;
            }
        }
        return Clutter.EVENT_PROPAGATE;
    }

    destroy() {
        this.close();
        if (this._updateId && this._client)
            this._client.disconnect(this._updateId);
        this._client = null;
        this._interfaceSettings.disconnect(this._schemeId);
        Main.layoutManager.removeChrome(this);
        super.destroy();
    }
});
