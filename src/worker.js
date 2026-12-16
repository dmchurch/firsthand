/* One game, in its own process.
 *
 * The interpreter reaches its own libraries through browser globals, so a
 * process hosts exactly one VM and a restore means a fresh process. That makes
 * the child process the architecture rather than an optimisation: `undo_to` is
 * "kill this one, start another, hand it the snapshot".
 *
 * Spawned with child_process.fork(), so the channel is Node's own IPC rather
 * than a framing protocol we would have to write and get wrong. Snapshots are
 * plain JSON (see spike/snapshot-shape.js), which is what makes that work.
 *
 * Nothing here decides policy. Retention, what counts as a turn worth keeping,
 * and the transcript all belong to the parent, which is where an adapter and
 * a game's own notion of state live. This process plays and reports.
 *
 * Requests:  { id, op: 'start'|'send'|'event'|'end', ... }
 * Replies:   { id, ok: true, turn, snapshot? } | { id, ok: false, error }
 *
 * A snapshot rides along in the reply rather than arriving as its own message.
 * That is deliberate: this process renumbers its turns from zero every time it
 * is replaced, so only the parent's numbering means anything, and a snapshot
 * that arrives attached to its turn needs no number of its own to be mapped.
 */
import { Session } from './session.js';

/** The one session this process will ever have. */
let session = null;

/** The snapshot the interpreter produced during the turn in flight, if any.
 *  Held for exactly as long as it takes to put it in the reply. */
let pendingSnapshot = null;

function send(message) {
    // process.send is absent if this file is run directly, which is a mistake
    // worth naming rather than crashing obscurely on.
    if (!process.send) {
        throw new Error('worker.js must be fork()ed, not run directly');
    }
    process.send(message);
}

/** A turn, trimmed to what crosses the channel, with any snapshot attached.
 *  `number` is this process's own count and is overwritten by the parent,
 *  whose numbering survives a restart. */
function wireTurn(turn) {
    const snapshot = pendingSnapshot;
    pendingSnapshot = null;
    return {
        snapshot,
        localNumber: turn.number,
        command: turn.command,
        markdown: turn.markdown,
        status: turn.status,
        wantsInput: !!turn.input,
        inputType: turn.input?.type ?? null,
        specialinput: turn.specialinput,
        over: turn.over,
        snapshotTaken: turn.snapshot === true,
    };
}

const ops = {
    /**
     * Boot the interpreter. `restoreFrom` resumes a snapshot, which is the
     * whole reason this process exists separately.
     *
     * The first turn after a restore is a *redraw*: the interpreter replays
     * the restored window buffer, so its markdown is the scrollback up to the
     * snapshot rather than new output. Saying so is the parent's only defence
     * against duplicating a transcript.
     */
    async start({ story, bytes, restoreFrom, expectSignature }) {
        if (session) throw new Error('this worker already has a session');
        session = await Session.start({
            story,
            bytes: bytes ? Uint8Array.from(bytes) : undefined,
            restoreFrom,
            expectSignature,
            // Hold it only until the reply goes out; the parent owns the
            // history, and a snapshot runs tens of kilobytes.
            onSnapshot: (_turn, snapshot) => { pendingSnapshot = snapshot; },
        });
        return {
            turn: wireTurn(session.current),
            signature: session.signature ?? null,
            redraw: !!restoreFrom,
        };
    },

    async send({ line }) {
        if (!session) throw new Error('no session; send start first');
        return { turn: wireTurn(await session.send(line)) };
    },

    /** The game's own out-of-band channel, for interfaces that have one. */
    async event({ value }) {
        if (!session) throw new Error('no session; send start first');
        return { turn: wireTurn(await session.sendEvent(value)) };
    },

    async end() {
        session?.end();
        // Reply before leaving, so the parent sees a clean close rather than
        // inferring one from a dead pipe.
        queueMicrotask(() => process.exit(0));
        return { closing: true };
    },
};

process.on('message', async (msg) => {
    const { id, op } = msg ?? {};
    const handler = ops[op];
    if (!handler) {
        send({ id, ok: false, error: `unknown op: ${op}` });
        return;
    }
    try {
        send({ id, ok: true, ...(await handler(msg)) });
    } catch (err) {
        // Errors are loud and empty-handed: what went wrong, never the values
        // it went wrong on.
        send({ id, ok: false, error: err?.message ?? String(err) });
    }
});

// A worker with no parent listening is a hang waiting to happen.
process.on('disconnect', () => process.exit(0));
