// SPDX-License-Identifier: GPL-3.0-or-later
// Run with `npm test`. Node runs this TypeScript file directly (type stripping).

import assert from 'node:assert/strict';
import {describe, it} from 'node:test';

import {ClipHistory, previewText} from '../src/history.ts';

const texts = (history: ClipHistory) => history.list().map(item => item.text);

describe('ClipHistory.add', () => {
    it('puts the newest copy first', () => {
        const history = new ClipHistory({maxItems: 10});
        history.add('one');
        history.add('two');
        assert.deepEqual(texts(history), ['two', 'one']);
    });

    it('moves a repeated copy to the top instead of duplicating it', () => {
        const history = new ClipHistory({maxItems: 10});
        const first = history.add('one', 1);
        history.add('two', 2);
        const again = history.add('one', 3);
        assert.deepEqual(texts(history), ['one', 'two']);
        assert.equal(again?.id, first?.id);
        assert.equal(again?.lastCopied, 3);
    });

    it('ignores blank and oversized text', () => {
        const history = new ClipHistory({maxItems: 10, maxTextLength: 5});
        assert.equal(history.add(''), null);
        assert.equal(history.add('  \n\t '), null);
        assert.equal(history.add('123456'), null);
        assert.notEqual(history.add('12345'), null);
        assert.equal(history.size, 1);
    });

    it('keeps text exactly as copied, including surrounding whitespace', () => {
        const history = new ClipHistory({maxItems: 10});
        history.add('  indented\n');
        assert.deepEqual(texts(history), ['  indented\n']);
    });

    it('drops the oldest unpinned items beyond the limit', () => {
        const history = new ClipHistory({maxItems: 2});
        history.add('a');
        history.add('b');
        history.add('c');
        assert.deepEqual(texts(history), ['c', 'b']);
    });
});

describe('pinning', () => {
    it('lists pinned items first and does not count them against the limit', () => {
        const history = new ClipHistory({maxItems: 2});
        const a = history.add('a')!;
        history.togglePin(a.id);
        history.add('b');
        history.add('c');
        history.add('d');
        assert.deepEqual(texts(history), ['a', 'd', 'c']);
    });

    it('keeps pinned items when clearing', () => {
        const history = new ClipHistory({maxItems: 10});
        const a = history.add('a')!;
        history.add('b');
        history.togglePin(a.id);
        assert.equal(history.clearUnpinned(), 1);
        assert.deepEqual(texts(history), ['a']);
    });

    it('keeps an item visible when it is unpinned, and trims on the next copy', () => {
        const history = new ClipHistory({maxItems: 1});
        const a = history.add('a')!;
        history.togglePin(a.id);
        history.add('b');
        assert.equal(history.togglePin(a.id), false);
        assert.deepEqual(texts(history), ['b', 'a']);
        history.add('c');
        assert.deepEqual(texts(history), ['c']);
    });

    it('returns null for unknown ids', () => {
        const history = new ClipHistory({maxItems: 1});
        assert.equal(history.togglePin(42), null);
        assert.equal(history.remove(42), false);
    });
});

describe('search', () => {
    const history = new ClipHistory({maxItems: 10});
    history.add('git commit -m "fix login"');
    history.add('https://ubuntu.com/download');
    history.add('Hello World');

    it('returns everything for an empty query', () => {
        assert.equal(history.search('   ').length, 3);
    });

    it('matches case-insensitively', () => {
        assert.deepEqual(history.search('hello').map(i => i.text), ['Hello World']);
    });

    it('requires every word to match, in any order', () => {
        assert.deepEqual(history.search('login git').map(i => i.text), ['git commit -m "fix login"']);
        assert.deepEqual(history.search('git ubuntu'), []);
    });
});

describe('snapshots', () => {
    it('cannot be used to change the history', () => {
        const history = new ClipHistory({maxItems: 10});
        const item = history.add('a')!;
        assert.throws(() => {
            (item as {pinned: boolean}).pinned = true;
        });
        assert.equal(history.get(item.id)?.pinned, false);
    });
});

describe('setMaxItems', () => {
    it('trims immediately when lowered', () => {
        const history = new ClipHistory({maxItems: 5});
        for (const t of ['a', 'b', 'c', 'd'])
            history.add(t);
        history.setMaxItems(2);
        assert.deepEqual(texts(history), ['d', 'c']);
    });
});

describe('previewText', () => {
    it('collapses whitespace and newlines', () => {
        assert.equal(previewText('  line one\n\n  line two\t'), 'line one line two');
    });

    it('truncates long text with an ellipsis', () => {
        assert.equal(previewText('abcdefghij', 5), 'abcd…');
    });

    it('never splits an emoji', () => {
        assert.equal(previewText('😀😀😀😀😀😀', 3), '😀😀…');
    });

    it('marks text as cut even when only whitespace was shown', () => {
        const text = 'x' + ' '.repeat(1000) + 'hidden';
        assert.ok(previewText(text, 10).endsWith('…'));
    });
});
