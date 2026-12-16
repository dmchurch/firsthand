/* The framing and dispatch layer, with no MCP and no game anywhere near it.
 *
 * Every case here is about a way a conversation can go wrong, because that is
 * the half a hand-rolled protocol has to earn: a client that sends nonsense
 * must get a well-formed refusal rather than a dead server, and a notification
 * must never be answered even when answering would be easy.
 */
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import test from 'node:test';

import {
    INTERNAL_ERROR, INVALID_REQUEST, METHOD_NOT_FOUND, PARSE_ERROR,
    RpcError, dispatch, serve,
} from '../src/rpc.js';

/** Run a conversation: write the given lines, end the stream, read replies. */
async function converse(methods, lines) {
    const input = new PassThrough();
    const output = new PassThrough();
    const written = [];
    output.on('data', (chunk) => written.push(chunk.toString('utf8')));

    const { closed } = serve({ input, output, methods, log: () => {} });
    for (const line of lines) input.write(line);
    input.end();
    await closed;
    // Handlers resolve on later ticks than `end`; let them finish.
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));

    return written.join('').split('\n').filter(Boolean).map((l) => JSON.parse(l));
}

const req = (id, method, params) => `${JSON.stringify(
    { jsonrpc: '2.0', id, method, ...(params ? { params } : {}) })}\n`;

test('a request is answered with its own id', async () => {
    const replies = await converse(
        { ping: () => ({ pong: true }) },
        [req(7, 'ping')],
    );
    assert.equal(replies.length, 1);
    assert.equal(replies[0].id, 7);
    assert.deepEqual(replies[0].result, { pong: true });
});

test('a handler returning nothing still produces a result, not an error', async () => {
    // JSON-RPC has no "void" response: a successful call must carry a result.
    const replies = await converse({ noop: () => undefined }, [req(1, 'noop')]);
    assert.deepEqual(replies[0].result, {});
    assert.equal(replies[0].error, undefined);
});

test('a notification is never answered', async () => {
    let ran = false;
    const replies = await converse(
        { note: () => { ran = true; return { ignored: 1 }; } },
        [`${JSON.stringify({ jsonrpc: '2.0', method: 'note' })}\n`],
    );
    assert.equal(ran, true, 'the handler should still run');
    assert.deepEqual(replies, []);
});

test('a notification is not answered even when it fails', async () => {
    // The tempting bug: an error path that forgets to check for an id.
    const replies = await converse(
        { boom: () => { throw new Error('no'); } },
        [
            `${JSON.stringify({ jsonrpc: '2.0', method: 'boom' })}\n`,
            `${JSON.stringify({ jsonrpc: '2.0', method: 'absent' })}\n`,
            `${JSON.stringify({ jsonrpc: '2.0' })}\n`,
        ],
    );
    assert.deepEqual(replies, []);
});

test('an unknown method is -32601 and names what was asked for', async () => {
    const replies = await converse({}, [req(2, 'nope')]);
    assert.equal(replies[0].error.code, METHOD_NOT_FOUND);
    assert.match(replies[0].error.message, /nope/);
});

test('invalid JSON is -32700 against a null id', async () => {
    const replies = await converse({}, ['{not json\n']);
    assert.equal(replies[0].error.code, PARSE_ERROR);
    assert.equal(replies[0].id, null);
});

test('a batch is refused rather than half-handled', async () => {
    // The 2026-07-28 stdio binding is one message per line. Batching existed
    // in 2025-03-26 and does not here, so an array is not a message.
    const replies = await converse(
        { ping: () => ({}) },
        [`${JSON.stringify([{ jsonrpc: '2.0', id: 1, method: 'ping' }])}\n`],
    );
    assert.equal(replies[0].error.code, INVALID_REQUEST);
    assert.equal(replies[0].id, null);
});

test('a wrong or missing jsonrpc version is -32600', async () => {
    const replies = await converse({ ping: () => ({}) }, [
        `${JSON.stringify({ jsonrpc: '1.0', id: 1, method: 'ping' })}\n`,
        `${JSON.stringify({ id: 2, method: 'ping' })}\n`,
    ]);
    assert.equal(replies.length, 2);
    for (const r of replies) assert.equal(r.error.code, INVALID_REQUEST);
});

test('a deliberate RpcError keeps its code and its data', async () => {
    const replies = await converse(
        { v: () => { throw new RpcError(-32022, 'Unsupported protocol version',
            { supported: ['2026-07-28'] }); } },
        [req(3, 'v')],
    );
    assert.equal(replies[0].error.code, -32022);
    assert.deepEqual(replies[0].error.data, { supported: ['2026-07-28'] });
});

test('any other throw becomes -32603 and carries nothing of the value', async () => {
    // This is the spoiler rule at the protocol edge. An exception built by
    // interpolating game state must not reach a client's log, so the thrown
    // message is dropped rather than forwarded.
    const secret = 'the-answer-is-in-this-string';
    const replies = await converse(
        {
            leak: () => { throw new Error(`failed on ${secret}`); },
            leakData: () => { const e = new Error('x'); e.data = secret; throw e; },
        },
        [req(4, 'leak'), req(5, 'leakData')],
    );
    assert.equal(replies.length, 2);
    for (const r of replies) {
        assert.equal(r.error.code, INTERNAL_ERROR);
        assert.equal(r.error.data, undefined);
        assert.ok(
            !JSON.stringify(r).includes(secret),
            'the thrown value reached the client',
        );
    }
});

test('framing survives several messages in one chunk, and one split across chunks', async () => {
    const methods = { echo: (p) => ({ saw: p.n }) };
    const both = req(1, 'echo', { n: 1 }) + req(2, 'echo', { n: 2 });
    const whole = req(3, 'echo', { n: 3 });
    const replies = await converse(methods, [
        both,
        whole.slice(0, 12),
        whole.slice(12),
    ]);
    assert.deepEqual(replies.map((r) => r.result.saw).sort(), [1, 2, 3]);
});

test('a last line with no trailing newline is still a message', async () => {
    const replies = await converse(
        { ping: () => ({ ok: 1 }) },
        [req(1, 'ping').trimEnd()],
    );
    assert.equal(replies.length, 1);
    assert.deepEqual(replies[0].result, { ok: 1 });
});

test('replies come back in the order they resolve, not the order they arrived', async () => {
    // Correlation is by id, so a slow turn must not hold a quick read behind
    // it. If this ever starts failing, the server has grown a queue.
    const methods = {
        slow: () => new Promise((r) => setTimeout(() => r({ which: 'slow' }), 20)),
        fast: () => ({ which: 'fast' }),
    };
    const input = new PassThrough();
    const output = new PassThrough();
    const order = [];
    output.on('data', (c) => {
        for (const line of c.toString('utf8').split('\n').filter(Boolean)) {
            order.push(JSON.parse(line).result.which);
        }
    });
    serve({ input, output, methods, log: () => {} });
    input.write(req(1, 'slow'));
    input.write(req(2, 'fast'));
    await new Promise((r) => setTimeout(r, 60));
    assert.deepEqual(order, ['fast', 'slow']);
});

test('dispatch can be used on its own, without a stream', async () => {
    // The MCP layer above wants to unit-test its methods without plumbing.
    const reply = await dispatch(
        { jsonrpc: '2.0', id: 'a', method: 'ping' },
        { ping: () => ({ ok: true }) },
    );
    assert.deepEqual(reply, { jsonrpc: '2.0', id: 'a', result: { ok: true } });
    assert.equal(
        await dispatch({ jsonrpc: '2.0', method: 'ping' }, { ping: () => ({}) }),
        null,
    );
});
