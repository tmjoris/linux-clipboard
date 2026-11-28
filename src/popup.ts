// SPDX-License-Identifier: GPL-3.0-or-later

import Clutter from 'gi://Clutter';
import type Meta from 'gi://Meta';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as AnimationUtils from 'resource:///org/gnome/shell/misc/animationUtils.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {type ClipHistory, type ClipItem, previewText} from './history.js';

export interface PopupCallbacks {
    /** The user picked an item. `target` is the window that had focus when the popup opened. */
    onActivate(item: ClipItem, target: Meta.Window | null): void;
    /** Whether private mode is on, to show a notice in the popup. */
    isPaused(): boolean;
}

interface Row {
    item: ClipItem;
    actor: St.BoxLayout;
}

/** How far Page Up / Page Down move the selection. */
const PAGE_STEP = 5;

/**
 * The history popup: opens at the pointer, takes the keyboard, and closes on
 * Escape, on a click outside, or when an item is picked.
 *
 * Keyboard focus stays in the search field the whole time; the arrow keys move
 * a highlighted "selected" row instead of moving focus.
 */
export class ClipPopup {
    readonly #history: ClipHistory;
    readonly #callbacks: PopupCallbacks;

    // These exist only while the popup is open.
    #backdrop: St.Widget | null = null;
    #panel: St.BoxLayout | null = null;
    #entry: St.Entry | null = null;
    #scroll: St.ScrollView | null = null;
    #list: St.BoxLayout | null = null;
    #grab: Clutter.Grab | null = null;
    #target: Meta.Window | null = null;
    #rows: Row[] = [];
    #selected = -1;

    constructor(history: ClipHistory, callbacks: PopupCallbacks) {
        this.#history = history;
        this.#callbacks = callbacks;
    }

    get isOpen(): boolean {
        return this.#backdrop !== null;
    }

    toggle(): void {
        if (this.isOpen)
            this.close();
        else
            this.open();
    }

    open(): void {
        if (this.isOpen)
            return;

        // Remember where the user was working, to paste back into it.
        this.#target = global.display.focus_window;

        const backdrop = this.#build();
        Main.layoutManager.uiGroup.add_child(backdrop);
        this.#grab = Main.pushModal(backdrop);

        this.#refresh(0);
        this.#placeAtPointer();
        this.#entry?.clutter_text.grab_key_focus();
    }

    close(): void {
        if (this.#grab) {
            Main.popModal(this.#grab);
            this.#grab = null;
        }
        this.#backdrop?.destroy();
        this.#backdrop = null;
        this.#panel = null;
        this.#entry = null;
        this.#scroll = null;
        this.#list = null;
        this.#rows = [];
        this.#selected = -1;
    }

    destroy(): void {
        this.close();
        this.#target = null;
    }

    // ----- Building -----

    #build(): St.Widget {
        // A transparent layer over the whole screen: a click on it, outside
        // the panel, closes the popup.
        const backdrop = new St.Widget({
            reactive: true,
            x: 0,
            y: 0,
            width: global.stage.width,
            height: global.stage.height,
        });
        backdrop.connect('button-press-event', (_actor, event) => {
            if (global.stage.get_event_actor(event) === backdrop) {
                this.close();
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        });

        // popup-menu-content picks up the Shell theme's colours (including
        // Ubuntu's Yaru theme and light/dark styles).
        const panel = verticalBox({
            style_class: 'popup-menu-content clipshelf-popup',
            reactive: true,
        });
        backdrop.add_child(panel);

        panel.add_child(this.#buildHeader());

        if (this.#callbacks.isPaused()) {
            panel.add_child(new St.Label({
                text: _('Private mode is on: new copies are not being saved.'),
                style_class: 'clipshelf-paused',
            }));
        }

        const entry = new St.Entry({
            style_class: 'clipshelf-search',
            hint_text: _('Type to search'),
            can_focus: true,
            x_expand: true,
        });
        entry.clutter_text.connect('text-changed', () => this.#refresh(0));
        entry.clutter_text.connect('key-press-event', (_actor, event) => this.#onKeyPress(event));
        panel.add_child(entry);

        const list = verticalBox({style_class: 'clipshelf-list', x_expand: true});
        const scroll = new St.ScrollView({
            style_class: 'clipshelf-scroll',
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
            x_expand: true,
            y_expand: true,
        });
        scroll.child = list;
        panel.add_child(scroll);

        panel.add_child(new St.Label({
            text: _('Enter paste · Ctrl+P pin · Shift+Del remove · Esc close'),
            style_class: 'clipshelf-footer',
        }));

        this.#backdrop = backdrop;
        this.#panel = panel;
        this.#entry = entry;
        this.#scroll = scroll;
        this.#list = list;
        return backdrop;
    }

    #buildHeader(): St.BoxLayout {
        const header = new St.BoxLayout({style_class: 'clipshelf-header', x_expand: true});
        header.add_child(new St.Label({
            text: _('Clipboard'),
            style_class: 'clipshelf-title',
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        }));

        const clearButton = new St.Button({
            label: _('Clear all'),
            style_class: 'clipshelf-clear',
            can_focus: false,
            accessible_name: _('Clear all except pinned'),
        });
        clearButton.connect('clicked', () => {
            this.#history.clearUnpinned();
            this.#refresh(0);
        });
        header.add_child(clearButton);
        return header;
    }

    #buildRow(item: ClipItem): St.BoxLayout {
        const row = new St.BoxLayout({
            style_class: 'clipshelf-row',
            x_expand: true,
            reactive: true,
            track_hover: true,
        });

        const preview = previewText(item.text);
        const label = new St.Label({
            text: preview,
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        label.clutter_text.ellipsize = Pango.EllipsizeMode.END;

        const main = new St.Button({
            child: label,
            style_class: 'clipshelf-row-main',
            x_expand: true,
            can_focus: false,
            accessible_name: preview,
        });
        main.connect('clicked', () => this.#activate(item));
        row.add_child(main);

        row.add_child(this.#iconButton(
            'view-pin-symbolic',
            item.pinned ? _('Unpin') : _('Pin'),
            item.pinned ? 'clipshelf-row-action clipshelf-pinned' : 'clipshelf-row-action',
            () => this.#togglePin(item)));
        row.add_child(this.#iconButton(
            'edit-delete-symbolic',
            _('Remove'),
            'clipshelf-row-action',
            () => this.#remove(item)));
        return row;
    }

    #iconButton(iconName: string, label: string, styleClass: string, onClick: () => void): St.Button {
        const button = new St.Button({
            child: new St.Icon({icon_name: iconName, icon_size: 16}),
            style_class: styleClass,
            can_focus: false,
            accessible_name: label,
            y_align: Clutter.ActorAlign.CENTER,
        });
        button.connect('clicked', onClick);
        return button;
    }

    #placeAtPointer(): void {
        const panel = this.#panel;
        if (!panel)
            return;
        const [pointerX, pointerY] = global.get_pointer();
        const area = Main.layoutManager.getWorkAreaForMonitor(global.display.get_current_monitor());
        const [, width] = panel.get_preferred_width(-1);
        const [, height] = panel.get_preferred_height(width);
        // Keep the whole panel on screen, next to the pointer.
        const x = clamp(pointerX, area.x, area.x + area.width - width);
        const y = clamp(pointerY, area.y, area.y + area.height - height);
        panel.set_position(Math.round(x), Math.round(y));
    }

    // ----- List contents and selection -----

    /** Rebuilds the list from the history and selects the row at `selectIndex`, clamped. */
    #refresh(selectIndex: number): void {
        const list = this.#list;
        if (!list || !this.#entry)
            return;

        const query = this.#entry.get_text();
        list.destroy_all_children();
        this.#rows = this.#history.search(query).map(item => ({item, actor: this.#buildRow(item)}));
        for (const row of this.#rows)
            list.add_child(row.actor);

        if (this.#rows.length === 0) {
            list.add_child(new St.Label({
                text: query ? _('No matches') : _('Nothing copied yet'),
                style_class: 'clipshelf-empty',
                x_align: Clutter.ActorAlign.CENTER,
            }));
        }

        this.#selected = -1;
        this.#select(Math.min(selectIndex, this.#rows.length - 1));
    }

    #select(index: number): void {
        this.#rows[this.#selected]?.actor.remove_style_pseudo_class('selected');
        this.#selected = index;
        const row = this.#rows[index];
        if (!row)
            return;
        row.actor.add_style_pseudo_class('selected');
        if (this.#scroll)
            AnimationUtils.ensureActorVisibleInScrollView(this.#scroll, row.actor);
    }

    #move(delta: number): void {
        if (this.#rows.length > 0)
            this.#select(clamp(this.#selected + delta, 0, this.#rows.length - 1));
    }

    #selectedItem(): ClipItem | null {
        return this.#rows[this.#selected]?.item ?? null;
    }

    // ----- Actions -----

    #activate(item: ClipItem): void {
        const target = this.#target;
        // Close first so focus goes back to the target window before pasting.
        this.close();
        this.#callbacks.onActivate(item, target);
    }

    #togglePin(item: ClipItem): void {
        this.#history.togglePin(item.id);
        this.#refresh(this.#indexOf(item.id));
    }

    #remove(item: ClipItem): void {
        const index = this.#indexOf(item.id);
        this.#history.remove(item.id);
        this.#refresh(index);
    }

    #indexOf(id: number): number {
        return Math.max(0, this.#rows.findIndex(row => row.item.id === id));
    }

    #onKeyPress(event: Clutter.Event): boolean {
        const key = event.get_key_symbol();
        const state = event.get_state();
        const ctrl = (state & Clutter.ModifierType.CONTROL_MASK) !== 0;
        const shift = (state & Clutter.ModifierType.SHIFT_MASK) !== 0;
        const selected = this.#selectedItem();

        switch (key) {
        case Clutter.KEY_Escape:
            this.close();
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Up:
            this.#move(-1);
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Down:
            this.#move(1);
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Page_Up:
            this.#move(-PAGE_STEP);
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Page_Down:
            this.#move(PAGE_STEP);
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Return:
        case Clutter.KEY_KP_Enter:
        case Clutter.KEY_ISO_Enter:
            if (selected)
                this.#activate(selected);
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Delete:
        case Clutter.KEY_KP_Delete:
            // Plain Delete edits the search text; Shift+Delete removes the item,
            // as in browser address-bar suggestions.
            if (shift && selected) {
                this.#remove(selected);
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        case Clutter.KEY_p:
        case Clutter.KEY_P:
            if (ctrl && selected) {
                this.#togglePin(selected);
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        default:
            return Clutter.EVENT_PROPAGATE;
        }
    }
}

/**
 * A vertical St.BoxLayout. Sets the orientation on the layout manager, which
 * works on every supported GNOME version (St's own `vertical` property was
 * deprecated in GNOME 48 in favour of `orientation`, which 46 and 47 lack).
 */
function verticalBox(params: Partial<St.BoxLayout.ConstructorProps>): St.BoxLayout {
    const box = new St.BoxLayout(params);
    (box.layout_manager as Clutter.BoxLayout).orientation = Clutter.Orientation.VERTICAL;
    return box;
}

function clamp(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(value, max));
}
