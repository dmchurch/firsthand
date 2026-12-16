/* A Blorb-wrapped story has to load.
 *
 * `gi_load` constructs a Blorb reader only if it finds one in its options or a
 * `BlorbClass` on `window`; given neither, a Blorb story dies at load with
 * "Blorb file could not be parsed because no BlorbClass is available." We
 * shipped that for a day, with `Session.start`'s own docstring advertising
 * `.ulx / .gblorb`.
 *
 * It was never going to show up against the game this was built for -- Hadean
 * Lands is a bare .ulx. Six of Plotkin's conformance programs are .gblorb,
 * because testing graphics, resources and autosave needs the container, and
 * one of those found it in thirty seconds. That is the whole argument for
 * developing against the throwaway shelf.
 *
 * The suite must still run with no game at all, so the end-to-end case skips
 * when the shelf isn't downloaded. The wiring check below always runs.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { Session } from '../src/session.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const BLORB = path.join(ROOT, 'fixtures', 'autosavetest.gblorb');
const haveBlorb = fs.existsSync(BLORB);

test('the vendored Blorb reader is where we think it is', () => {
    // gi_blorb.js sits under glkote/, not quixe/ -- the same counterintuitive
    // split that hides gi_load.js under quixe/. If upstream moves it, fail
    // here with the path rather than inside the VM with a confusing stack.
    const at = path.join(ROOT, 'vendor', 'quixe', 'src', 'glkote', 'gi_blorb.js');
    assert.ok(fs.existsSync(at),
        `gi_blorb.js is not at ${path.relative(ROOT, at)}; find where it moved`);
});

test('a Blorb-wrapped story loads and takes a snapshot', { skip: !haveBlorb }, async () => {
    const session = await Session.start({ story: BLORB });
    try {
        assert.equal(session.current.number, 0);
        // Autosave fires on resuming from a real input event, so turn 0 has
        // none legitimately; turn 1 must.
        const turn = await session.send('look');
        assert.equal(turn.number, 1);
        assert.equal(turn.snapshot, true, 'no snapshot was taken for turn 1');

        const snap = session.snapshots.byTurn.get(1);
        assert.ok(snap, 'turn 1 has no stored snapshot');
        // The architecture of undo_to rests on this: a snapshot must survive
        // a JSON round trip, because restore happens in a different process.
        assert.equal(JSON.stringify(JSON.parse(JSON.stringify(snap))),
            JSON.stringify(snap),
            'a snapshot does not survive a JSON round trip');
        assert.equal(typeof session.signature, 'string');
    } finally {
        session.end();
    }
});
