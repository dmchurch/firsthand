/* A game across processes, and undo that is a restore.
 *
 * This is the one thing in the project that cannot be tested in a single
 * process, because the thing being tested *is* "start another interpreter".
 * It needs a real story file, so it skips when the conformance shelf has not
 * been downloaded -- the suite still runs with no game at all.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { Game } from '../src/game.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const STORY = path.join(ROOT, 'fixtures', 'glulxercise.ulx');
const skip = !fs.existsSync(STORY) && 'conformance shelf not downloaded';

test('a game plays across a worker process', { skip }, async () => {
    const game = await Game.start({ story: STORY });
    try {
        assert.equal(game.current.number, 0, "the opening turn should be turn 0");
        const first = await game.send('help');
        assert.equal(first.number, 1);
        assert.ok(first.markdown.length > 0, 'the game said nothing');
        assert.equal(first.wantsInput, true);
        assert.equal(typeof game.signature, 'string');
    } finally {
        await game.end();
    }
});

test('undo lands on a turn and says which', { skip }, async () => {
    const game = await Game.start({ story: STORY });
    try {
        await game.send('help');
        await game.send('gestalt');
        const third = await game.send('help');
        assert.equal(third.number, 3);
        assert.equal(game.turns.length, 4, "turn 0 plus three commands");

        const back = await game.undoTo(2);
        assert.equal(back.reached, 2, 'did not land on turn 2');
        assert.equal(back.exact, true);
        assert.equal(back.reason, null);

        // The history after the restore point is no longer the game's.
        assert.equal(game.turns.length, 3, "turns 0, 1 and 2 remain");
        assert.equal(game.current.number, 2);

        // The redraw is handed back labelled, and is not a turn.
        assert.ok(back.redraw, 'no redraw reported');
        assert.ok(back.redraw.markdown.includes('Gestalt'),
            'the restored VM does not carry the work done before the snapshot');
        assert.ok(!game.transcript().includes(back.redraw.markdown),
            'the redraw leaked into the transcript, duplicating it');

        // And the restored interpreter still plays.
        const next = await game.send('help');
        assert.equal(next.number, 3);
        assert.ok(next.markdown.length > 0);
    } finally {
        await game.end();
    }
});

test('undo past the earliest snapshot fails loudly', { skip }, async () => {
    const game = await Game.start({ story: STORY });
    try {
        await game.send('help');
        await assert.rejects(
            () => game.undoTo(-1),
            /no snapshot at or before turn -1/,
            'asking for an impossible turn should say so, not land somewhere',
        );
    } finally {
        await game.end();
    }
});
