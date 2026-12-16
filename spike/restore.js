/* Does restoring a snapshot into a fresh interpreter actually work?
 *
 * Everything about the MCP server's shape rests on yes. `undo_to(143)` means
 * handing turn 143's snapshot to a new interpreter, and an interpreter is one
 * per process, so it means a new process. If this does not work, the design
 * goes back to the game's own shallow undo stack and the "don't count undos"
 * requirement cannot be met.
 *
 * It cannot be tested in one process, for exactly that reason. So:
 *
 *   node spike/restore.js capture <file>   play some turns, save the snapshot
 *   node spike/restore.js restore <file>   start fresh, resume from it
 *
 * The snapshot file goes wherever you point it -- use a temp directory, since
 * nothing a game needs may live in this tree.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { Session } from '../src/session.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const STORY = process.env.FIRSTHAND_STORY
    ?? path.join(HERE, '..', 'fixtures', 'glulxercise.ulx');

const [, , mode, file] = process.argv;
if (!['capture', 'restore', 'fresh'].includes(mode) || (mode !== 'fresh' && !file)) {
    console.error('usage: node spike/restore.js capture|restore <file> | fresh');
    process.exit(2);
}

if (mode === 'fresh') {
    // The baseline: what turn 0 looks like with no snapshot at all, so the
    // restored one has something to be compared against.
    const session = await Session.start({ story: STORY });
    console.log(`fresh turn 0: markdown length ${session.current.markdown.length}`);
    console.log('--- in full ---');
    console.log(session.current.markdown);
    console.log('--- end ---');
    session.end();
    process.exit(0);
}

/** Something to do that leaves a mark in VM state we can look for later. */
const SCRIPT = ['help', 'gestalt'];

if (mode === 'capture') {
    const session = await Session.start({ story: STORY });
    console.log(`turn 0: ${session.current.markdown.split('\n')[0].slice(0, 60)}`);

    let last = session.current;
    for (const line of SCRIPT) {
        last = await session.send(line);
        console.log(`turn ${last.number} (${line}): snapshot=${last.snapshot}`
            + `  ${last.markdown.split('\n')[0].slice(0, 60)}`);
    }

    const snapshot = session.snapshots.byTurn.get(last.number);
    if (!snapshot) throw new Error(`no snapshot for turn ${last.number}`);

    fs.writeFileSync(file, JSON.stringify({
        turn: last.number,
        signature: session.signature,
        markdown: last.markdown,
        snapshot,
    }));
    console.log(`\nwrote turn ${last.number} to ${file}`
        + ` (${fs.statSync(file).size} bytes, signature ${session.signature.slice(0, 12)}…)`);
    session.end();
} else {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    console.log(`restoring turn ${saved.turn}, signature ${saved.signature.slice(0, 12)}…`);

    const session = await Session.start({
        story: STORY,
        restoreFrom: saved.snapshot,
        expectSignature: saved.signature,
    });

    const first = session.current;
    console.log(`\nfirst turn after restore: number=${first.number}`);
    console.log(`wants input: ${!!first.input}`);
    console.log(`markdown length: ${first.markdown.length}`);
    console.log('--- first turn, in full ---');
    console.log(first.markdown);
    console.log('--- end ---');

    /* Checking the first *line* was a bad test: after an autorestore the
     * interpreter may replay the whole window buffer, banner and all, so the
     * banner's presence says nothing. The discriminator has to be whether the
     * output carries the work done before the snapshot -- here, the `gestalt`
     * command's reply, which a fresh start cannot have produced. */
    const carriesEarlierWork = /gestalt/i.test(first.markdown);
    console.log(`\ncarries pre-snapshot output: ${carriesEarlierWork}`);
    console.log('(compare against `node spike/restore.js fresh` for a baseline)');

    session.end();
}
