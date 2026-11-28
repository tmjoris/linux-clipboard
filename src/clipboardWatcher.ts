// SPDX-License-Identifier: GPL-3.0-or-later

import Meta from 'gi://Meta';
import St from 'gi://St';

/**
 * MIME types that password managers (KeePassXC, KDE apps and others) add to a
 * copy to mark it as secret. Copies carrying any of them are never recorded.
 */
export const SECRET_MIME_TYPES: ReadonlySet<string> = new Set([
    'x-kde-passwordManagerHint',
]);

/**
 * Calls `onText` with the text of every new clipboard (Ctrl+C) copy.
 *
 * Only GNOME Shell itself can see clipboard changes on Wayland, which is why
 * this has to run inside an extension rather than a separate app.
 */
export class ClipboardWatcher {
    readonly #clipboard = St.Clipboard.get_default();
    readonly #onText: (text: string) => void;
    readonly #shouldIgnore: () => boolean;
    #selection: Meta.Selection | null = null;
    #ownerChangedId = 0;

    /**
     * @param onText called with each newly copied text
     * @param shouldIgnore checked on every copy; return true to skip it
     *   (private mode, lock screen)
     */
    constructor(onText: (text: string) => void, shouldIgnore: () => boolean) {
        this.#onText = onText;
        this.#shouldIgnore = shouldIgnore;
    }

    start(): void {
        if (this.#selection)
            return;
        this.#selection = global.display.get_selection();
        this.#ownerChangedId = this.#selection.connect('owner-changed', (_selection, selectionType) => {
            // PRIMARY (select-to-paste) is ignored: it changes on every text selection.
            if (selectionType === Meta.SelectionType.SELECTION_CLIPBOARD)
                this.#capture();
        });
    }

    stop(): void {
        if (this.#selection && this.#ownerChangedId)
            this.#selection.disconnect(this.#ownerChangedId);
        this.#selection = null;
        this.#ownerChangedId = 0;
    }

    #capture(): void {
        if (this.#shouldIgnore())
            return;

        const mimeTypes = this.#clipboard.get_mimetypes(St.ClipboardType.CLIPBOARD);
        if (mimeTypes.some(type => SECRET_MIME_TYPES.has(type)))
            return;

        this.#clipboard.get_text(St.ClipboardType.CLIPBOARD, (_clipboard, text) => {
            // The transfer is asynchronous: the extension may have been disabled,
            // or private mode switched on, while it was running.
            if (this.#selection === null || this.#shouldIgnore())
                return;
            if (text)
                this.#onText(text);
        });
    }
}
