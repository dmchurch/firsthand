import assert from 'node:assert/strict';
import test from 'node:test';

import { SnapshotStore, captureAutosave } from '../src/snapshots.js';

test('an uninteresting turn gets a number but no snapshot', () => {
    const store = new SnapshotStore();
    assert.equal(store.record(0, 'start', true), true);
    assert.equal(store.record(1, 'learned something', true), true);
    assert.equal(store.record(2, 'just walked about', false), false);

    assert.deepEqual(store.turns, [0, 1]);
    assert.equal(store.has(2), false);
});

test('the first turn is kept even if it looks uninteresting', () => {
    const store = new SnapshotStore();
    // There is nothing before it, so it is the only way back to the start.
    assert.equal(store.record(0, 'start', false), true);
    assert.deepEqual(store.turns, [0]);
});

test('going back to a skipped turn lands earlier, and says why', () => {
    const store = new SnapshotStore();
    store.record(0, 'a', true);
    store.record(1, 'b', true);
    store.record(2, 'c', false);
    store.record(3, 'd', false);

    const exact = store.nearestAtOrBefore(1);
    assert.equal(exact.exact, true);
    assert.equal(exact.snapshot, 'b');
    assert.equal(exact.reason, null);

    const near = store.nearestAtOrBefore(3);
    assert.equal(near.exact, false);
    assert.equal(near.turn, 1);
    assert.equal(near.snapshot, 'b');
    assert.match(near.reason, /changed nothing/);
});

test('retention drops the middle, never the start', () => {
    const store = new SnapshotStore({ keep: 3 });
    for (let i = 0; i < 6; i++) store.record(i, `s${i}`, true);

    assert.equal(store.size, 3);
    assert.equal(store.earliest, 0, 'the start stays reachable');
    assert.deepEqual(store.turns, [0, 4, 5]);

    const dropped = store.nearestAtOrBefore(2);
    assert.equal(dropped.turn, 0);
    assert.match(dropped.reason, /retention limit/);
});

test('asking for a turn before anything was kept returns nothing', () => {
    const store = new SnapshotStore();
    assert.equal(store.nearestAtOrBefore(0), null);
    store.record(5, 'late', true);
    assert.equal(store.nearestAtOrBefore(3), null);
});

test('the autosave capture intercepts snapshots and passes the rest through', () => {
    const calls = [];
    const realDialog = {
        autosave_write: () => calls.push('should not happen'),
        autosave_read: () => 'should not happen',
        file_write: (...args) => { calls.push(['file_write', ...args]); return true; },
        streaming: true,
    };

    let captured = null;
    const wrapped = captureAutosave(realDialog, {
        onWrite: (sig, snap) => { captured = { sig, snap }; },
        onRead: () => 'the one we asked for',
    });

    wrapped.autosave_write('sig-123', { ram: [1, 2, 3] });
    assert.deepEqual(captured, { sig: 'sig-123', snap: { ram: [1, 2, 3] } });
    assert.equal(wrapped.autosave_read('sig-123'), 'the one we asked for');

    // Ordinary file operations still reach the real Dialog, so an in-game
    // save continues to write a real, portable file.
    assert.equal(wrapped.file_write('ref', 'data'), true);
    assert.deepEqual(calls, [['file_write', 'ref', 'data']]);
    assert.equal(wrapped.streaming, true);
});
