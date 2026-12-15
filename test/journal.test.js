import assert from 'node:assert/strict';
import test from 'node:test';

import defs from './fixtures/fake-game-defs.js';
import { Journal, UndiscoveredError, diffStates } from '../src/journal.js';

const { stateSequence: TURNS } = defs;

test('the journal refuses what the player has not discovered', (t) => {
    const j = new Journal(defs);
    j.update(TURNS[0]);

    // The definitions contain this. The player has not found it.
    assert.ok('blue-solution' in defs.recipes.formulas_title);
    assert.equal(j.has('formula', 'blue-solution'), false);
    assert.throws(() => j.title('formula', 'blue-solution'), UndiscoveredError);
    assert.throws(() => j.description('formula', 'blue-solution'), UndiscoveredError);

    // And the refusal does not leak the key it refused.
    try {
        j.title('formula', 'blue-solution');
    } catch (err) {
        assert.ok(!JSON.stringify({ m: err.message, ...err }).includes('blue-solution'));
    }
});

test('listing never includes undiscovered entries', () => {
    const j = new Journal(defs);
    j.update(TURNS[0]);
    assert.deepEqual(j.list('formula'), []);
    assert.deepEqual(j.list('ritual'), []);
    assert.deepEqual(j.list('fact'), []);
    assert.deepEqual(j.list('room').map((e) => e.key), ['atrium']);

    j.update(TURNS[1]);
    assert.deepEqual(j.list('formula').map((e) => e.key), ['blue-solution']);
    // Still only one of the two facts, though both are defined.
    assert.equal(Object.keys(defs.recipes.facts_title).length, 2);
    assert.deepEqual(j.list('fact').map((e) => e.key), ['about-the-lamp']);
});

test('a discovered entry renders, and variants follow the flags', () => {
    const j = new Journal(defs);
    for (const s of TURNS.slice(0, 4)) j.update(s);

    // Known but never performed still counts as known.
    assert.equal(j.has('ritual', 'light-the-lamp'), true);
    assert.equal(j.title('ritual', 'light-the-lamp'), 'Lighting the Lamp');

    // Turn 5 sets a flag that selects a variant of the same key.
    j.update(TURNS[4]);
    assert.equal(j.title('ritual', 'light-the-lamp'), 'Lighting the Lamp (again)');
    assert.match(j.description('ritual', 'light-the-lamp'), /shorter now/);
});

test('the diff is the journal notice', () => {
    const j = new Journal(defs);
    j.update(TURNS[0]);

    const gained = j.update(TURNS[1]);
    assert.deepEqual(gained.newFormulas, ['blue-solution']);
    assert.deepEqual(gained.newFacts, ['about-the-lamp']);
    assert.equal(gained.anythingNew, true);

    const learned = diffStates(TURNS[2], TURNS[3]);
    assert.deepEqual(learned.newRituals, ['light-the-lamp']);

    const performed = diffStates(TURNS[3], TURNS[4]);
    assert.deepEqual(performed.nowPerformed, ['light-the-lamp']);
    assert.deepEqual(performed.newFacts, ['about-the-tower']);
});

test('moving into a new room is news; nothing else about it is', () => {
    // Turn 2 -> 3 moves to the cellar for the first time: worth a snapshot.
    const first = diffStates(TURNS[1], TURNS[2]);
    assert.equal(first.movedTo, 0x6020);
    assert.deepEqual(first.newRooms, [0x6020]);
    assert.equal(first.anythingNew, true);

    // The same move again, to a room already visited, with nothing else
    // changed, is the case Danielle's rule exempts from snapshotting.
    const again = diffStates(TURNS[2], { ...TURNS[2], room_addr: 0x6010 });
    assert.equal(again.movedTo, 0x6010);
    assert.deepEqual(again.newRooms, []);
    assert.equal(again.anythingNew, false);
});

test('a bad kind is an error, not a silent empty', () => {
    const j = new Journal(defs);
    j.update(TURNS[0]);
    assert.throws(() => j.known('spells'), /unknown journal kind/);
    assert.throws(() => j.description('room', 'atrium'), /no description/);
});
