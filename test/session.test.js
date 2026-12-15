/* These need a real interpreter and a real story file, so they skip when the
 * fixture is absent. The rest of the suite deliberately needs neither: a
 * suite that requires a download is a suite nobody runs.
 *
 * The target is Plotkin's Glulx conformance program, not a novel. Fetch with:
 *   curl -sL https://eblong.com/zarf/glulx/glulxercise.ulx -o fixtures/glulxercise.ulx
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { Session } from '../src/session.js';

const STORY = path.join(
    path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'glulxercise.ulx');
const have = fs.existsSync(STORY);
const skip = have ? false : 'fixtures/glulxercise.ulx not present';

/* One interpreter per process, so one session for the whole file. The tests
 * below therefore share it and run in order, which is a constraint of the
 * thing being tested rather than a shortcut. */
const s = have ? await Session.start({ story: STORY }) : null;

test('a session starts and hands back a first turn', { skip }, () => {
    assert.equal(s.current.number, 0);
    assert.equal(s.current.command, null);
    assert.match(s.current.markdown, /test chamber/i);
    assert.equal(s.current.input.type, 'line');
    assert.equal(s.current.over, false);
});

test('starting a second session fails fast rather than hanging',
    { skip }, async () => {
        await assert.rejects(() => Session.start({ story: STORY }),
            /already running in this process/);
    });

test('a command produces the next turn, and the echo is not doubled',
    { skip }, async () => {
        const turn = await s.send('help');

        assert.equal(turn.number, 1);
        assert.equal(turn.command, 'help');
        assert.match(turn.markdown, /test chamber/i);
        // The game echoes the command back as an `input` run; the renderer
        // drops it so a transcript carries it exactly once.
        assert.ok(!turn.markdown.startsWith('help'));
        assert.equal((turn.markdown.match(/^help$/gm) ?? []).length, 0);
    });

test('style runs survive the whole path, as markdown', { skip }, () => {
    // glulxercise names itself with a header style on the first screen.
    assert.match(s.turns[0].markdown, /\*\*Glulxercise\*\*/);
});

test('the transcript accumulates turns with their commands', { skip }, () => {
    const text = s.transcript();

    assert.match(text, /\*\*> help\*\*/);
    assert.ok(s.turns.length >= 2);
    // Turns are separated, so a reader can tell where one ends.
    assert.match(text, /\n---\n/);
});

test('an unrecognised command still produces a turn', { skip }, async () => {
    const turn = await s.send('xyzzy');
    assert.equal(turn.command, 'xyzzy');
    assert.ok(turn.markdown.length > 0);
    assert.equal(turn.over, false);
});
