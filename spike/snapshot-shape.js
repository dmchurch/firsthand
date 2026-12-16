/* What shape is a VM snapshot, and does it survive JSON?
 *
 * The answer decides the architecture. `undo_to(turn)` has to restore a
 * snapshot into a *fresh* interpreter, and an interpreter is one per process,
 * so restore means a new child process. If a snapshot is plain JSON the parent
 * can keep them all in memory and hand one down the pipe. If it carries typed
 * arrays or anything else JSON flattens, the child has to persist them itself
 * -- which immediately needs an explicit out-of-tree directory, because
 * nothing a game needs may live in the working tree.
 *
 * Run: node spike/snapshot-shape.js [story]
 * Default story is the conformance program that exercises exactly this.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { Session } from '../src/session.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT = path.join(HERE, '..', 'fixtures', 'autosavetest.gblorb');

/** Describe a value's structure without printing any of a game's content. */
function describe(value, depth = 0, seen = new Set()) {
    if (value === null) return 'null';
    const t = typeof value;
    if (t !== 'object') return t;
    if (seen.has(value)) return 'CIRCULAR';
    seen.add(value);

    if (ArrayBuffer.isView(value)) {
        return `${value.constructor.name}(${value.length})`;
    }
    if (Array.isArray(value)) {
        if (!value.length) return 'array(0)';
        const kinds = new Set(value.slice(0, 50).map((v) => describe(v, depth + 1, seen)));
        return `array(${value.length}) of {${[...kinds].join(' | ')}}`;
    }
    const ctor = value.constructor?.name ?? 'Object';
    if (depth >= 2) return `${ctor}{...}`;
    const entries = Object.entries(value)
        .map(([k, v]) => `${k}: ${describe(v, depth + 1, seen)}`);
    return `${ctor}{ ${entries.join(', ')} }`;
}

const story = process.argv[2] ?? DEFAULT;
const session = await Session.start({ story });

console.log('=== turn 0 ===');
console.log('snapshot taken:', session.current.snapshot);
console.log('(autosave fires on resuming from input, so turn 0 having none is correct)');

// Any line will do; we only need the VM to resume from a real input event.
const turn = await session.send('look');
console.log();
console.log('=== turn 1 ===');
console.log('snapshot taken:', turn.snapshot);
console.log('signature:', typeof session.signature, JSON.stringify(session.signature)?.slice(0, 80));

const snap = session.snapshots.byTurn.get(turn.number);
if (snap === undefined) {
    console.log('no snapshot stored for turn', turn.number);
} else {
    console.log();
    console.log('--- structure ---');
    console.log(describe(snap));

    console.log();
    console.log('--- JSON round trip ---');
    let json;
    try {
        json = JSON.stringify(snap);
        console.log('stringify: ok,', json.length, 'chars');
    } catch (err) {
        console.log('stringify: FAILED —', err.message);
    }
    if (json) {
        const back = JSON.parse(json);
        const again = JSON.stringify(back);
        console.log('reparse identical:', again === json);
        console.log('structure after round trip:');
        console.log(describe(back));
    }
}

session.end();
