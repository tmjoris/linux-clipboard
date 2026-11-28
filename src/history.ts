// SPDX-License-Identifier: GPL-3.0-or-later

/*
 * Clipboard history storage.
 *
 * This module has no GNOME imports on purpose: it holds all the rules about
 * what is kept, in what order and for how long, so they can be unit tested
 * with plain Node (see test/history.test.ts).
 *
 * History lives in memory only. Nothing here is ever written to disk.
 */

export interface ClipItem {
    readonly id: number;
    readonly text: string;
    readonly pinned: boolean;
    /** When the text was last copied, in milliseconds since the epoch. */
    readonly lastCopied: number;
}

export interface HistoryOptions {
    /** How many unpinned entries to keep. Pinned entries do not count. */
    maxItems: number;
    /** Texts longer than this many characters are not recorded. */
    maxTextLength?: number;
}

/** Large enough for code snippets and documents, small enough to stay cheap in memory. */
export const DEFAULT_MAX_TEXT_LENGTH = 100_000;

interface Entry {
    id: number;
    text: string;
    pinned: boolean;
    lastCopied: number;
}

export class ClipHistory {
    /** Most recently copied first. */
    #entries: Entry[] = [];
    #nextId = 1;
    #maxItems: number;
    readonly #maxTextLength: number;

    constructor(options: HistoryOptions) {
        this.#maxItems = sanitizeMax(options.maxItems);
        this.#maxTextLength = options.maxTextLength ?? DEFAULT_MAX_TEXT_LENGTH;
    }

    get size(): number {
        return this.#entries.length;
    }

    /**
     * Records a copied text. Copying a text that is already in the history
     * moves it to the top instead of adding a duplicate.
     *
     * Returns the stored item, or null when the text was not recorded
     * (blank, or longer than the limit).
     */
    add(text: string, now: number = Date.now()): ClipItem | null {
        if (text.trim().length === 0 || text.length > this.#maxTextLength)
            return null;

        const index = this.#entries.findIndex(entry => entry.text === text);
        let entry: Entry;
        if (index >= 0) {
            [entry] = this.#entries.splice(index, 1);
            entry.lastCopied = now;
        } else {
            entry = {id: this.#nextId++, text, pinned: false, lastCopied: now};
        }

        this.#entries.unshift(entry);
        this.#trim();
        return snapshot(entry);
    }

    get(id: number): ClipItem | null {
        const entry = this.#find(id);
        return entry ? snapshot(entry) : null;
    }

    remove(id: number): boolean {
        const index = this.#entries.findIndex(entry => entry.id === id);
        if (index < 0)
            return false;
        this.#entries.splice(index, 1);
        return true;
    }

    /** Pins or unpins an item. Returns the new pinned state, or null if the item is gone. */
    togglePin(id: number): boolean | null {
        const entry = this.#find(id);
        if (!entry)
            return null;
        entry.pinned = !entry.pinned;
        // No trim here: an item must not disappear the moment it is unpinned.
        // The history shrinks back to its limit on the next copy.
        return entry.pinned;
    }

    /** Removes every unpinned item and returns how many were removed. Pinned items stay. */
    clearUnpinned(): number {
        const before = this.#entries.length;
        this.#entries = this.#entries.filter(entry => entry.pinned);
        return before - this.#entries.length;
    }

    setMaxItems(maxItems: number): void {
        this.#maxItems = sanitizeMax(maxItems);
        this.#trim();
    }

    /** Pinned items first, then the rest; each group most recent first. */
    list(): ClipItem[] {
        const pinned = this.#entries.filter(entry => entry.pinned);
        const others = this.#entries.filter(entry => !entry.pinned);
        return [...pinned, ...others].map(snapshot);
    }

    /**
     * Items containing every word of the query, ignoring case, in list() order.
     * An empty query returns everything.
     */
    search(query: string): ClipItem[] {
        const terms = query.toLocaleLowerCase().split(/\s+/).filter(term => term.length > 0);
        if (terms.length === 0)
            return this.list();
        return this.list().filter(item => {
            const haystack = item.text.toLocaleLowerCase();
            return terms.every(term => haystack.includes(term));
        });
    }

    #find(id: number): Entry | undefined {
        return this.#entries.find(entry => entry.id === id);
    }

    /** Drops the oldest unpinned items until the unpinned count fits the limit. */
    #trim(): void {
        let unpinned = this.#entries.filter(entry => !entry.pinned).length;
        for (let i = this.#entries.length - 1; i >= 0 && unpinned > this.#maxItems; i--) {
            if (!this.#entries[i].pinned) {
                this.#entries.splice(i, 1);
                unpinned--;
            }
        }
    }
}

/**
 * A one-line preview of a text for display: runs of whitespace (including
 * newlines) become single spaces, and long texts are cut with an ellipsis.
 */
export function previewText(text: string, maxChars = 120): string {
    // Only the start of a very long text can be shown, so avoid scanning all of it.
    const head = text.length > maxChars * 4 ? text.slice(0, maxChars * 4) : text;
    const collapsed = head.replace(/\s+/g, ' ').trim();
    // Array.from splits by code point, so emoji and other astral characters are never cut in half.
    const chars = Array.from(collapsed);
    if (chars.length <= maxChars && head.length === text.length)
        return collapsed;
    return `${chars.slice(0, maxChars - 1).join('').trimEnd()}…`;
}

function snapshot(entry: Entry): ClipItem {
    return Object.freeze({...entry});
}

function sanitizeMax(value: number): number {
    return Number.isFinite(value) ? Math.max(1, Math.floor(value)) : 1;
}
