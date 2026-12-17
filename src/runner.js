/* The runner: it supervises games and runs no interpreter.
 *
 * AGENTS.md, "The runner, and why the server is not the thing that holds the
 * game": the process a client is free to kill must not be the process holding
 * the game. A modern MCP server is stateless by construction and a game in
 * progress is the most stateful thing imaginable, so the game lives here
 * instead, and the server becomes a disposable client.
 *
 * This file is the supervision, with no I/O in it at all: no sockets, no
 * process arguments, no stderr. `src/channel.js` puts a protocol on it and
 * `src/runner-main.js` puts a process around that. The split is what makes
 * the TTL testable in milliseconds instead of ten minutes -- `now` and the
 * sweep are both injectable, so a test moves time rather than waiting for it.
 *
 * One interpreter per process is why `Game` forks a worker (see "Things that
 * bit us"), and it is why nothing here imports `session.js`. A test asserts
 * that, by walking this file's import graph rather than trusting the comment.
 */
import crypto from 'node:crypto';

import { Game } from './game.js';

/** Ten minutes, per AGENTS.md. A connection timeout, not a policy about games. */
export const DEFAULT_TTL_MS = 10 * 60 * 1000;

/**
 * Mint a handle.
 *
 * Random and non-numeric, the owner's ruling: a guessable handle is a handle
 * anyone can use. 128 bits of base64url, which is 22 characters and fits
 * `src/paths.js`'s `[A-Za-z0-9_-]+` exactly, so a handle is always a legal
 * directory name and no encoding step can ever be forgotten.
 */
export function mintId() {
    return crypto.randomBytes(16).toString('base64url');
}

/** A game the runner has no record of. One error, deliberately. */
export class NoSuchGame extends Error {
    constructor() {
        // The message names no handle. A handle is a capability, and this
        // reply goes to whoever asked -- which is not necessarily whoever
        // holds it. It also does not distinguish "never existed" from
        // "expired", because that difference is itself information about
        // handles the caller does not have.
        super('no such game');
        this.name = 'NoSuchGame';
    }
}

/**
 * A caller's argument is wrong, and saying so is safe.
 *
 * Typed rather than recognised by its message. `channel.js` has to decide
 * which failures may carry their text out to a client, and it used to do that
 * by matching the message with a regular expression -- so renaming a message
 * here would silently downgrade the reply to a bare internal error, with
 * nothing failing to say so. These messages are written by hand and never
 * built from game state, which is what makes them safe to forward.
 */
export class BadArgument extends Error {
    constructor(message) {
        super(message);
        this.name = 'BadArgument';
    }
}

export class Runner {
    /**
     * @param {object} [opts]
     * @param {number} [opts.ttlMs]  idle time before a game is stopped.
     * @param {() => number} [opts.now]  injectable clock, for tests.
     * @param {(line: string) => void} [opts.log]  stderr, by convention.
     * @param {typeof Game} [opts.GameClass]  injectable, so the supervision
     *   can be tested without an interpreter or a story file.
     */
    constructor({ ttlMs = DEFAULT_TTL_MS, now = Date.now, log, GameClass = Game } = {}) {
        this.ttlMs = ttlMs;
        this.now = now;
        this.log = log ?? (() => {});
        this.GameClass = GameClass;
        /** @type {Map<string, {game: object, lastSeen: number}>} */
        this.games = new Map();
        this.closed = false;
    }

    get size() { return this.games.size; }

    /** Open a new game and return its handle plus the opening turn. */
    async open({ story, worthKeeping, keep } = {}) {
        if (this.closed) throw new Error('runner is shutting down');
        if (typeof story !== 'string' || story === '') {
            throw new BadArgument('open needs a story path');
        }
        const game = await this.GameClass.start({ story, worthKeeping, keep });
        const id = mintId();
        this.games.set(id, { game, lastSeen: this.now() });
        // The handle is not logged: it is a capability.
        this.log(`opened a game (${this.games.size} now running)`);
        return { gameId: id, turn: game.current };
    }

    /**
     * Look a game up and mark it used. **Every** call that touches a game goes
     * through here, which is what makes "any request resets the TTL" true by
     * construction rather than by remembering to do it in nine places.
     */
    #touch(gameId) {
        const entry = typeof gameId === 'string' ? this.games.get(gameId) : undefined;
        if (!entry) throw new NoSuchGame();
        entry.lastSeen = this.now();
        return entry.game;
    }

    /** The orienting view: where the game is, and the recent stretch of play. */
    attach(gameId) {
        const game = this.#touch(gameId);
        return { gameId, turn: game.current, turns: game.turns.length };
    }

    async play(gameId, line) {
        const game = this.#touch(gameId);
        if (typeof line !== 'string') throw new BadArgument('play needs a line of input');
        const turn = await game.send(line);
        this.#touch(gameId);   // the turn can outlast the TTL on a slow game
        return { turn };
    }

    /** The game's own out-of-band channel, which `go_to` will ride on. */
    async event(gameId, value) {
        const game = this.#touch(gameId);
        const turn = await game.event(value);
        this.#touch(gameId);
        return { turn };
    }

    async undo(gameId, turn) {
        const game = this.#touch(gameId);
        if (!Number.isInteger(turn) || turn < 0) {
            throw new BadArgument('undo needs a turn number');
        }
        const result = await game.undoTo(turn);
        this.#touch(gameId);
        return result;
    }

    /**
     * The transcript, paginated by line range, defaulting to the most recent
     * stretch -- AGENTS.md settles the shape and not the size, so `tail` is a
     * decision of mine, and the owner endorsed 120 on 2026-12-16 — so it is
     * a default with a ruling behind it now, not an unexamined one.
     */
    transcript(gameId, { from, to, tail = 120 } = {}) {
        const game = this.#touch(gameId);
        const lines = game.transcript().split('\n');
        const total = lines.length;
        const start = Number.isInteger(from) ? Math.max(0, from)
            : Math.max(0, total - tail);
        const end = Number.isInteger(to) ? Math.min(total, to) : total;
        return { from: start, to: end, total, lines: lines.slice(start, end) };
    }

    /** Stop one game. Idempotent: closing an unknown game is not an error. */
    async close(gameId) {
        const entry = typeof gameId === 'string' ? this.games.get(gameId) : undefined;
        if (!entry) return { closed: false };
        this.games.delete(gameId);
        await entry.game.end();
        this.log(`closed a game (${this.games.size} now running)`);
        return { closed: true };
    }

    /** What is running, without naming anything that is not already known. */
    list() {
        const at = this.now();
        return [...this.games.entries()].map(([gameId, e]) => ({
            gameId,
            turns: e.game.turns.length,
            idleMs: at - e.lastSeen,
        }));
    }

    /**
     * Stop every game idle longer than the TTL.
     *
     * AGENTS.md calls TTL expiry the guaranteed flush point. Persistence is
     * not built, so there is nothing to flush yet -- but this is the one place
     * it will go, and it is called out here so the next person does not have
     * to find it.
     */
    async sweep() {
        const at = this.now();
        const stale = [...this.games.entries()]
            .filter(([, e]) => at - e.lastSeen >= this.ttlMs)
            .map(([id]) => id);
        for (const id of stale) {
            this.log('a game passed its idle timeout; stopping it');
            await this.close(id);   // <- the flush point, when there is one
        }
        return stale.length;
    }

    /** Stop everything. Used on shutdown. */
    async shutdown() {
        this.closed = true;
        const ids = [...this.games.keys()];
        for (const id of ids) await this.close(id);
        return ids.length;
    }
}
