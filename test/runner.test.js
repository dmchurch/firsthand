/* The runner's supervision and its internal protocol, with no interpreter.
 *
 * `Runner` takes its `Game` class as a parameter precisely so this file can
 * exist: the suite must keep needing no game at all, and supervision is about
 * handles, timeouts and bookkeeping rather than about playing. The fake below
 * implements only what `Runner` actually touches, so if `Runner` starts
 * reaching for more of `Game`, these tests fail by `TypeError` rather than
 * quietly passing against a stub that grew to match.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import {
    CHANNEL_MISMATCH, CHANNEL_VERSION, NO_SUCH_GAME, checkVersion, methodsFor,
} from '../src/channel.js';
import { DEFAULT_TTL_MS, NoSuchGame, Runner, mintId } from '../src/runner.js';
import { gameDir } from '../src/paths.js';
import { dispatch } from '../src/rpc.js';

/** The least `Game` that `Runner` can supervise. */
class FakeGame {
    static started = 0;
    static async start({ story }) {
        FakeGame.started += 1;
        return new FakeGame(story);
    }

    constructor(story) {
        this.story = story;
        this.ended = false;
        this._turns = [{ number: 0, markdown: 'the banner' }];
    }

    get current() { return this._turns[this._turns.length - 1]; }
    get turns() { return [...this._turns]; }

    async send(line) {
        const turn = { number: this._turns.length, markdown: `you typed ${line}` };
        this._turns.push(turn);
        return turn;
    }

    async event(value) {
        const turn = { number: this._turns.length, markdown: `event ${value}` };
        this._turns.push(turn);
        return turn;
    }

    async undoTo(turn) {
        this._turns = this._turns.filter((t) => t.number <= turn);
        return { reached: turn, exact: true, reason: null, redraw: { markdown: 'redraw' } };
    }

    transcript() { return this._turns.map((t, i) => `line ${i}`).join('\n'); }
    async end() { this.ended = true; }
}

/** A runner with a clock a test can move. */
function fixture({ ttlMs = DEFAULT_TTL_MS } = {}) {
    let clock = 1_000_000;
    const runner = new Runner({
        ttlMs, GameClass: FakeGame, now: () => clock,
    });
    return { runner, advance: (ms) => { clock += ms; }, at: () => clock };
}

const ok = { channel: CHANNEL_VERSION };

// --- handles ---------------------------------------------------------------

test('a handle is random, non-numeric, and a legal directory name', () => {
    const ids = new Set();
    for (let i = 0; i < 200; i += 1) {
        const id = mintId();
        assert.match(id, /^[A-Za-z0-9_-]+$/, 'must satisfy paths.js');
        assert.ok(Number.isNaN(Number(id)) || /[A-Za-z_-]/.test(id),
            'must not be a bare number');
        ids.add(id);
    }
    assert.equal(ids.size, 200, 'two handles collided in 200 draws');
    // The real coupling: a handle has to survive the path layer untouched.
    assert.doesNotThrow(() => gameDir(mintId(), { env: { FIRSTHAND_STATE: '/tmp/x' } }));
});

// --- lookups and the handle-as-capability rule -----------------------------

test('an unknown game is one error, and it echoes no handle', async () => {
    const { runner } = fixture();
    const secret = 'Zm9yZ2VkLWhhbmRsZQ';
    for (const call of [
        () => runner.attach(secret),
        () => runner.play(secret, 'north'),
        () => runner.transcript(secret),
        () => runner.undo(secret, 1),
        () => runner.event(secret, 'x'),
    ]) {
        await assert.rejects(async () => call(), (err) => {
            assert.ok(err instanceof NoSuchGame, 'should be NoSuchGame');
            assert.ok(!err.message.includes(secret), 'the error echoed the handle');
            return true;
        });
    }
});

test('a non-string handle is refused like any other unknown one', async () => {
    const { runner } = fixture();
    for (const bad of [undefined, null, 42, {}, []]) {
        await assert.rejects(async () => runner.attach(bad), NoSuchGame);
    }
});

// --- the TTL ---------------------------------------------------------------

test('any request resets the idle timeout', async () => {
    const { runner, advance } = fixture({ ttlMs: 1000 });
    const { gameId } = await runner.open({ story: 'fake.ulx' });

    advance(900);
    runner.attach(gameId);          // a request, so the clock restarts
    advance(900);
    assert.equal(await runner.sweep(), 0, 'should still be alive');

    advance(200);                   // now 1100 ms since the attach
    assert.equal(await runner.sweep(), 1, 'should have expired');
    assert.equal(runner.size, 0);
});

test('a sweep stops the stale game and leaves the fresh one', async () => {
    const { runner, advance } = fixture({ ttlMs: 1000 });
    const a = await runner.open({ story: 'a.ulx' });
    advance(1500);
    const b = await runner.open({ story: 'b.ulx' });

    assert.equal(await runner.sweep(), 1);
    assert.equal(runner.size, 1);
    assert.doesNotThrow(() => runner.attach(b.gameId));
    await assert.rejects(async () => runner.attach(a.gameId), NoSuchGame);
});

test('expiry ends the game rather than dropping it on the floor', async () => {
    const { runner, advance } = fixture({ ttlMs: 10 });
    const { gameId } = await runner.open({ story: 'a.ulx' });
    const game = runner.games.get(gameId).game;
    advance(20);
    await runner.sweep();
    assert.equal(game.ended, true, 'the worker process would have been left running');
});

// --- lifecycle -------------------------------------------------------------

test('close is idempotent and shutdown takes everything with it', async () => {
    const { runner } = fixture();
    const a = await runner.open({ story: 'a.ulx' });
    await runner.open({ story: 'b.ulx' });

    assert.deepEqual(await runner.close(a.gameId), { closed: true });
    assert.deepEqual(await runner.close(a.gameId), { closed: false });

    assert.equal(await runner.shutdown(), 1);
    assert.equal(runner.size, 0);
    await assert.rejects(async () => runner.open({ story: 'c.ulx' }), /shutting down/);
});

test('open refuses a missing story rather than starting something', async () => {
    const { runner } = fixture();
    const before = FakeGame.started;
    for (const bad of [undefined, '', 42]) {
        await assert.rejects(async () => runner.open({ story: bad }), /needs a story path/);
    }
    assert.equal(FakeGame.started, before, 'should not have started a game');
});

// --- transcript pagination -------------------------------------------------

test('the transcript defaults to the most recent stretch and honours a range', async () => {
    const { runner } = fixture();
    const { gameId } = await runner.open({ story: 'a.ulx' });
    for (let i = 0; i < 50; i += 1) await runner.play(gameId, `cmd ${i}`);

    const tail = runner.transcript(gameId, { tail: 10 });
    assert.equal(tail.lines.length, 10);
    assert.equal(tail.to, tail.total);
    assert.equal(tail.from, tail.total - 10);

    const window = runner.transcript(gameId, { from: 2, to: 5 });
    assert.deepEqual(window.lines, ['line 2', 'line 3', 'line 4']);

    // A range past the end clamps rather than throwing or returning holes.
    const past = runner.transcript(gameId, { from: 0, to: 10_000 });
    assert.equal(past.to, past.total);
});

// --- the version field, which cannot be retrofitted ------------------------

test('the version must be exact, and the refusal names both sides', () => {
    assert.doesNotThrow(() => checkVersion({ channel: CHANNEL_VERSION }));
    for (const got of [undefined, '0', '2', 1, null, '1.0']) {
        assert.throws(() => checkVersion({ channel: got }), (err) => {
            assert.equal(err.code, CHANNEL_MISMATCH);
            assert.equal(err.data.expected, CHANNEL_VERSION);
            assert.match(err.message, new RegExp(`speaks ${CHANNEL_VERSION}`));
            // The caller's version appears too: a log reader should not have
            // to parse JSON to learn which half to upgrade.
            assert.match(err.message,
                got === undefined ? /\(none\)/ : new RegExp(String(got).replace('.', '\\.')));
            return true;
        });
    }
});

test('every method checks the version, including the liveness probe', async () => {
    const { runner } = fixture();
    const methods = methodsFor(runner);
    assert.ok(Object.keys(methods).length >= 8, 'expected the whole table');

    for (const name of Object.keys(methods)) {
        await assert.rejects(async () => methods[name]({}), (err) => {
            assert.equal(err.code, CHANNEL_MISMATCH, `${name} skipped the check`);
            return true;
        });
    }
});

// --- the protocol end to end, through rpc.js -------------------------------

test('a game can be opened, played, rewound and closed over the method table', async () => {
    const { runner } = fixture();
    const methods = methodsFor(runner);

    const opened = await methods['game/open']({ ...ok, story: 'a.ulx' });
    const gameId = opened.gameId;
    assert.match(gameId, /^[A-Za-z0-9_-]+$/);
    assert.equal(opened.turn.number, 0, 'the opening turn is the banner');

    const played = await methods['game/play']({ ...ok, gameId, line: 'north' });
    assert.equal(played.turn.number, 1);

    const listed = await methods['game/list'](ok);
    assert.equal(listed.games.length, 1);
    assert.equal(listed.games[0].gameId, gameId);

    const undone = await methods['game/undo']({ ...ok, gameId, turn: 0 });
    assert.equal(undone.reached, 0);
    assert.equal(undone.exact, true);

    const hello = await methods['runner/hello'](ok);
    assert.equal(hello.channel, CHANNEL_VERSION);
    assert.equal(hello.games, 1);

    assert.deepEqual(await methods['game/close']({ ...ok, gameId }), { closed: true });
});

test('an unknown game comes back as 1002 through dispatch, with no handle in it', async () => {
    const { runner } = fixture();
    const secret = 'Zm9yZ2VkLWhhbmRsZQ';
    const reply = await dispatch(
        {
            jsonrpc: '2.0',
            id: 7,
            method: 'game/attach',
            params: { ...ok, gameId: secret },
        },
        methodsFor(runner),
        { log: () => {} },
    );
    assert.equal(reply.error.code, NO_SUCH_GAME);
    assert.ok(!JSON.stringify(reply).includes(secret), 'the handle reached the wire');
});

test('a bad argument is -32602 and a thrown surprise is still -32603', async () => {
    const { runner } = fixture();
    const methods = methodsFor(runner);
    const { gameId } = await runner.open({ story: 'a.ulx' });

    const bad = await dispatch(
        { jsonrpc: '2.0', id: 1, method: 'game/undo', params: { ...ok, gameId, turn: 'soon' } },
        methods, { log: () => {} },
    );
    assert.equal(bad.error.code, -32602);

    // A failure that is none of our named kinds keeps rpc.js's behaviour:
    // a fixed message and no data, so game content cannot ride out on it.
    const secret = 'the-answer-is-in-this-string';
    const exploding = methodsFor(new Runner({
        GameClass: class { static async start() { throw new Error(`broke on ${secret}`); } },
    }));
    const boom = await dispatch(
        { jsonrpc: '2.0', id: 2, method: 'game/open', params: { ...ok, story: 'a.ulx' } },
        exploding, { log: () => {} },
    );
    assert.equal(boom.error.code, -32603);
    assert.ok(!JSON.stringify(boom).includes(secret), 'the thrown value reached the client');
});
