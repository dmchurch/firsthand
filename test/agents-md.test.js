/* AGENTS.md makes claims about this repository. Those are testable.
 *
 * Four outside reads of that file found, between them, several instances of
 * one defect: the document asserting a state the tree did not have. The ignore
 * rules claimed a protection they did not give; the Layout section described
 * an `adapters/` directory that was not there. Each time the repair was prose,
 * and prose has no parser.
 *
 * So the claims that can be checked are checked here. This is a small test and
 * it is the only defence in this project that has ever actually worked on this
 * class of bug.
 *
 * It did not cover enough of Status to be that, though: on 2026-12-15 the
 * worker/parent split landed, and the Working row went on omitting
 * src/worker.js and src/game.js while the "Capture only" row went on denying
 * the restore that had just been pushed -- with the suite green throughout,
 * because the only rows under test were the two about things that did not
 * exist. The two tests added after that audit compare the Working row to the
 * contents of src/ in both directions, and tie the snapshots row to whether
 * the code actually has a restore path.
 *
 * Both were checked against the stale file before being trusted: each fails on
 * the 2026-12-15 Status table and passes on the corrected one. The first
 * version of the snapshots test passed on both, because /snapshots/i matched
 * `src/snapshots.js` in the Working row and `find` returned that row instead.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const AGENTS = fs.readFileSync(path.join(ROOT, 'AGENTS.md'), 'utf8');

/** The Status table's "Not written yet" row, which is the single home for
 *  what does and does not exist. */
function statusSaysUnwritten(name) {
    const row = AGENTS.split('\n').find((l) => l.startsWith('| **Not written yet**'));
    assert.ok(row, 'AGENTS.md has no "Not written yet" row in Status');
    return row.includes(name);
}

/** Every row of the Status table, raw. The section is bounded by its own
 *  heading and the next `## `, so a row moved out of Status stops counting. */
function statusRows() {
    const lines = AGENTS.split('\n');
    const start = lines.findIndex((l) => l.startsWith('## Status'));
    assert.ok(start >= 0, 'AGENTS.md has no Status section');
    const rows = [];
    for (let i = start + 1; i < lines.length; i += 1) {
        if (lines[i].startsWith('## ')) break;
        if (lines[i].startsWith('| **')) rows.push(lines[i]);
    }
    assert.ok(rows.length > 0, 'the Status section has no table rows');
    return rows;
}

/** Rows that assert something exists. The rows about what does not exist are
 *  excluded, because naming an unwritten file there is the point of them. */
function rowsClaimingExistence() {
    return statusRows().filter(
        (l) => !l.startsWith('| **Not written yet**') && !l.startsWith('| **Unbuilt'),
    );
}

test('Status agrees with the tree about adapters/', () => {
    const exists = fs.existsSync(path.join(ROOT, 'adapters'));
    const claimed = statusSaysUnwritten('`adapters/`');
    assert.notEqual(
        exists && claimed,
        true,
        'adapters/ exists but Status still lists it as not written yet',
    );
    assert.notEqual(
        !exists && !claimed,
        true,
        'adapters/ does not exist and Status no longer says so',
    );
});

test('Status agrees with the tree about the MCP surface', () => {
    // The surface is a server entry point. When one appears under src/, the
    // Status row has to stop calling it unwritten.
    const candidates = ['src/mcp.js', 'src/server.js', 'src/mcp-server.js'];
    const exists = candidates.some((p) => fs.existsSync(path.join(ROOT, p)));
    const claimed = statusSaysUnwritten('MCP surface');
    assert.notEqual(
        exists && claimed,
        true,
        'an MCP entry point exists but Status still lists the surface as not written yet',
    );
});

test('Status names every file in src/, and every src/ file it claims exists', () => {
    // This is the gap that let the Status table go stale while the suite
    // stayed green: src/worker.js and src/game.js were written, pushed, and
    // never named here, because nothing compared the Working row to the tree.
    const onDisk = fs.readdirSync(path.join(ROOT, 'src'))
        .filter((f) => f.endsWith('.js'))
        .sort();
    const section = statusRows().join('\n');
    const unnamed = onDisk.filter((f) => !section.includes(`src/${f}`));
    assert.deepEqual(
        unnamed, [],
        `Status does not name these files that exist in src/: ${unnamed.join(', ')}`,
    );

    const named = [...rowsClaimingExistence().join('\n')
        .matchAll(/src\/([A-Za-z0-9_.-]+\.js)/g)].map((m) => m[1]);
    const ghosts = [...new Set(named)].filter((f) => !onDisk.includes(f)).sort();
    assert.deepEqual(
        ghosts, [],
        `Status claims these files exist and src/ does not have them: ${ghosts.join(', ')}`,
    );
});

test('the snapshots row does not deny a restore the code implements', () => {
    // The row read "Capture only ... There is no restore and no undo-to-turn"
    // for fifty minutes after restore landed and was pushed. A row that
    // describes a capability has to be checkable against the capability.
    // Match on prose, not on paths: `src/snapshots.js` in the Working row
    // matched a bare /snapshots/i first, and `find` returned that row
    // silently, which made the first version of this test pass vacuously.
    // Requiring exactly one match is what turns the next such collision
    // into a failure instead of a wrong answer.
    const prose = (l) => l.replace(/`[^`]*`/g, '');
    const matches = statusRows().filter((l) => /snapshots/i.test(prose(l)));
    assert.equal(
        matches.length, 1,
        `expected exactly one Status row about snapshots, found ${matches.length}`,
    );
    const row = matches[0];
    const src = (f) => fs.readFileSync(path.join(ROOT, 'src', f), 'utf8');
    const restores = src('session.js').includes('restoreFrom')
        && src('game.js').includes('undoTo');
    if (restores) {
        assert.ok(
            !/no restore|no undo|capture only/i.test(row),
            'session.js takes restoreFrom and game.js has undoTo, '
            + 'but the Status row still says there is no restore',
        );
    } else {
        assert.ok(
            /no restore|capture only/i.test(row),
            'the code has no restore path and Status no longer says so',
        );
    }
});

test('the four hazard filenames are still named in the file', () => {
    // You cannot avoid what you cannot recognise. If a rename ever drops one
    // of these from the prose, the rule quietly stops covering it.
    for (const name of ['recipes.js', 'gamedefs.js', 'mapdefs.js', 'hooks.js']) {
        assert.ok(
            AGENTS.includes(name),
            `AGENTS.md no longer names the hazard file ${name}`,
        );
    }
});

test('every section AGENTS.md cross-references by heading exists', () => {
    // Start here points at a section by name; a renamed heading would leave a
    // reader looking for guidance that is no longer labelled.
    const headings = AGENTS.split('\n')
        .filter((l) => l.startsWith('## '))
        .map((l) => l.slice(3).trim());
    // Not the date: the heading carries one, and hard-coding it here would
    // make updating the date an edit to the test.
    assert.ok(headings.some((h) => h.startsWith('Status')), 'no Status heading');
    assert.ok(
        headings.includes('Do not spoil the game you are building the tool for'),
        'Start here item 6 points at a section heading that no longer exists',
    );
});
