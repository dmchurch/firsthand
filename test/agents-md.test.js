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
    assert.ok(headings.includes('Status, as of 2026-12-15')
        || headings.some((h) => h.startsWith('Status')),
    'no Status heading');
    assert.ok(
        headings.includes('Do not spoil the game you are building the tool for'),
        'Start here item 6 points at a section heading that no longer exists',
    );
});
