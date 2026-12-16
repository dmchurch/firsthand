/* A game, across however many interpreter processes it takes.
 *
 * `Session` is one interpreter, and an interpreter is one per process. `Game`
 * is the thing above that: it owns the turn history, the snapshots and the
 * transcript, and it replaces its worker whenever the game has to be rewound.
 * Those are the parts that must outlive a process, because `undo_to(143)`
 * means starting a fresh interpreter and handing it turn 143's snapshot.
 *
 * So the split is: the worker plays, and this decides. Retention policy, what
 * counts as a turn worth keeping, and eventually a game's own notion of state
 * all belong here, where an adapter can reach them.
 */
import { fork } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { SnapshotStore } from './snapshots.js';
import { turnToMarkdown } from './render.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WORKER = path.join(HERE, 'worker.js');

/** A worker process and the request/reply bookkeeping for it. */
class Worker {
    #child;
    #pending = new Map();
    #nextId = 1;

    constructor(child) {
        this.#child = child;
        child.on('message', (msg) => {
            const waiting = this.#pending.get(msg?.id);
            if (!waiting) return;
            this.#pending.delete(msg.id);
            if (msg.ok) waiting.resolve(msg);
            else waiting.reject(new Error(msg.error ?? 'worker failed'));
        });
        // A worker that dies mid-request must fail its caller rather than
        // leave a promise hanging for ever.
        child.on('exit', (code, signal) => {
            const why = `interpreter process exited (${signal ?? `code ${code}`})`;
            for (const [, waiting] of this.#pending) waiting.reject(new Error(why));
            this.#pending.clear();
        });
    }

    request(op, body = {}) {
        const id = this.#nextId++;
        return new Promise((resolve, reject) => {
            this.#pending.set(id, { resolve, reject });
            this.#child.send({ id, op, ...body });
        });
    }

    async close() {
        if (this.#child.exitCode !== null || this.#child.signalCode) return;
        try {
            await this.request('end');
        } catch {
            // Already gone, or going. Either way there is nothing to wait for.
        }
        this.#child.kill();
    }
}

export class Game {
    /**
     * @param {object} opts
     * @param {string} opts.story  path to the story file. Read by the worker,
     *   from the player's own installation -- never from this repository.
     * @param {(turn, previous) => boolean} [opts.worthKeeping]  whether a turn
     *   deserves a snapshot. Layer 1 cannot tell; an adapter can.
     * @param {number} [opts.keep]  snapshot retention limit.
     */
    static async start({ story, worthKeeping, keep } = {}) {
        if (!story) throw new Error('Game.start needs a story path');
        const game = new Game({ story, worthKeeping, keep });
        const reply = await game.#spawn({});
        // The opening turn is a turn: it is the game's banner, and a
        // transcript without it starts mid-sentence.
        game.#append(reply.turn);
        return game;
    }

    #story;
    #worthKeeping;
    #turns = [];
    #worker = null;
    /* The parent's numbering, and the only one that means anything: a worker
     * counts from zero again every time it is replaced, so "undo to turn 143"
     * would stop referring to anything the first time it was used. */
    #nextNumber = 0;

    constructor({ story, worthKeeping, keep }) {
        this.#story = story;
        this.#worthKeeping = worthKeeping ?? (() => true);
        this.snapshots = new SnapshotStore({ keep });
        this.signature = null;
    }

    /** Start a worker, optionally resuming from a snapshot. */
    async #spawn({ restoreFrom }) {
        const child = fork(WORKER, [], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
        this.#worker = new Worker(child);
        const reply = await this.#worker.request('start', {
            story: this.#story,
            restoreFrom,
            // Once a signature is known, every later worker must agree with
            // it: a snapshot means nothing against a different build.
            expectSignature: this.signature ?? undefined,
        });
        if (reply.signature) this.signature = reply.signature;
        return reply;
    }

    get current() { return this.#turns[this.#turns.length - 1] ?? null; }
    get turns() { return [...this.#turns]; }

    /** Give a turn the parent's number, keep its snapshot, drop the rest. */
    #append(wire) {
        const { snapshot, localNumber, ...rest } = wire;
        const turn = { ...rest, number: this.#nextNumber++ };
        const previous = this.#turns[this.#turns.length - 1] ?? null;
        this.#turns.push(turn);
        if (snapshot) {
            // Retention is decided here, where an adapter can reach it; the
            // worker holds no policy and keeps no history.
            turn.kept = this.snapshots.record(
                turn.number, snapshot, this.#worthKeeping(turn, previous));
        } else {
            turn.kept = false;
        }
        return turn;
    }

    /** Send a command. Resolves when the game next wants something. */
    async send(line) {
        const { turn } = await this.#worker.request('send', { line });
        return this.#append(turn);
    }

    /** The game's own out-of-band channel, where it has one. */
    async event(value) {
        const { turn } = await this.#worker.request('event', { value });
        return this.#append(turn);
    }

    /**
     * Go back to a turn. The interpreter cannot be rewound, so this replaces
     * it: the worker is closed and a new one resumes from that turn's
     * snapshot.
     *
     * Reports the turn actually reached, which may be earlier than the one
     * asked for -- a turn that changed nothing has no snapshot, and one may
     * have been dropped by the retention limit. Saying which is the point;
     * silently landing somewhere else is how an undo becomes a surprise.
     *
     * @returns {{reached: number, exact: boolean, reason: string|null,
     *            redraw: object}}
     */
    async undoTo(turn) {
        const found = this.snapshots.nearestAtOrBefore(turn);
        if (!found) {
            throw new Error(
                `no snapshot at or before turn ${turn};`
                + ` the earliest kept is ${this.snapshots.earliest}`);
        }
        await this.#worker.close();
        const reply = await this.#spawn({ restoreFrom: found.snapshot });

        // Everything after the restore point is no longer the game's history.
        // Filtered by number rather than sliced by index, so it stays correct
        // however the two ever come apart.
        this.#turns = this.#turns.filter((t) => t.number <= found.turn);
        this.#nextNumber = found.turn + 1;

        return {
            reached: found.turn,
            exact: found.exact,
            reason: found.reason,
            // The first turn after a restore is a redraw -- the interpreter
            // replays the restored window buffer, so this markdown is the
            // scrollback, not new output. Handed back labelled so a caller
            // cannot mistake it for a turn and duplicate the transcript.
            redraw: reply.turn,
        };
    }

    /** The game so far, as markdown. Redraws are not turns and are not here. */
    transcript() {
        return this.#turns.map((t) => turnToMarkdown(t)).join('\n\n---\n\n');
    }

    async end() {
        await this.#worker?.close();
        this.#worker = null;
    }
}
