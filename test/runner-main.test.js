/* The runner as a listening process: arguments, a real socket, and the one
 * structural claim worth asserting rather than commenting.
 *
 * These use a real named pipe on Windows and a real Unix socket elsewhere,
 * because the thing being tested is precisely that `src/rpc.js` works over one
 * -- AGENTS.md asserts it does, on the strength of the spec's stdio page, and
 * an assertion in a document is not a passing test.
 *
 * Still no game: the runner opens none here.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { CHANNEL_MISMATCH, CHANNEL_VERSION } from '../src/channel.js';
import { listen, parseArgs } from '../src/runner-main.js';

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');

/** A fresh address per test, since a pipe name cannot be shared. */
let seq = 0;
function address() {
    seq += 1;
    const name = `firsthand-test-${process.pid}-${seq}`;
    return process.platform === 'win32'
        ? `\\\\.\\pipe\\${name}`
        : path.join(os.tmpdir(), `${name}.sock`);
}

/** One request, one reply, over a real socket. */
function ask(addr, request) {
    return new Promise((resolve, reject) => {
        const sock = net.connect(addr);
        let buf = '';
        sock.setEncoding('utf8');
        sock.on('error', reject);
        sock.on('connect', () => sock.write(`${JSON.stringify(request)}\n`));
        sock.on('data', (chunk) => {
            buf += chunk;
            const cut = buf.indexOf('\n');
            if (cut !== -1) {
                sock.end();
                resolve(JSON.parse(buf.slice(0, cut)));
            }
        });
    });
}

test('--listen is required, and there is no default address', () => {
    assert.throws(() => parseArgs([]), /--listen <address> is required/);
    assert.throws(() => parseArgs(['--listen']), /needs a value/);
    assert.throws(() => parseArgs(['--listen', 'x', '--nope']), /unknown argument/);
    assert.throws(() => parseArgs(['--listen', 'x', '--ttl-ms', '0']), /must be positive/);
    assert.throws(() => parseArgs(['--listen', 'x', '--ttl-ms', 'soon']), /must be positive/);

    const good = parseArgs(['--listen', 'pipe', '--ttl-ms', '5000']);
    assert.equal(good.listen, 'pipe');
    assert.equal(good.ttlMs, 5000);
});

test('rpc.js really does work over a socket, not just in principle', async () => {
    const addr = address();
    const started = await listen({ address: addr, sweepMs: 1_000_000 });
    try {
        const reply = await ask(addr, {
            jsonrpc: '2.0', id: 1, method: 'runner/hello',
            params: { channel: CHANNEL_VERSION },
        });
        assert.equal(reply.id, 1);
        assert.equal(reply.result.channel, CHANNEL_VERSION);
        assert.equal(reply.result.games, 0);
        assert.equal(reply.result.pid, process.pid);
    } finally {
        await started.stop();
    }
});

test('a version mismatch is refused over the wire, with both versions in it', async () => {
    const addr = address();
    const started = await listen({ address: addr, sweepMs: 1_000_000 });
    try {
        const reply = await ask(addr, {
            jsonrpc: '2.0', id: 2, method: 'runner/hello', params: { channel: '0' },
        });
        assert.equal(reply.error.code, CHANNEL_MISMATCH);
        assert.equal(reply.error.data.expected, CHANNEL_VERSION);
        assert.equal(reply.error.data.received, '0');
    } finally {
        await started.stop();
    }
});

test('several clients are served at once, because the server is disposable', async () => {
    // AGENTS.md: the MCP server may be cycled per request. That only works if
    // the runner does not treat a connection as a session.
    const addr = address();
    const started = await listen({ address: addr, sweepMs: 1_000_000 });
    try {
        const replies = await Promise.all([1, 2, 3, 4].map((id) => ask(addr, {
            jsonrpc: '2.0', id, method: 'game/list', params: { channel: CHANNEL_VERSION },
        })));
        assert.deepEqual(replies.map((r) => r.id).sort(), [1, 2, 3, 4]);
        for (const r of replies) assert.deepEqual(r.result.games, []);
    } finally {
        await started.stop();
    }
});

test('a second runner on the same address is refused, and says so plainly', async () => {
    const addr = address();
    const started = await listen({ address: addr, sweepMs: 1_000_000 });
    try {
        await assert.rejects(
            () => listen({ address: addr, sweepMs: 1_000_000 }),
            /a runner is already listening on/,
        );
    } finally {
        await started.stop();
    }
});

test('stopping closes the listener, so the address is free again', async () => {
    const addr = address();
    const first = await listen({ address: addr, sweepMs: 1_000_000 });
    await first.stop();
    const second = await listen({ address: addr, sweepMs: 1_000_000 });
    await second.stop();
    // On POSIX the socket file must not be left behind for the next run to
    // trip over; on Windows a pipe is not a file and there is nothing to check.
    if (process.platform !== 'win32') {
        assert.equal(fs.existsSync(addr), false, 'a stale socket file was left behind');
    }
});

/** Every module `entry` statically imports, transitively, within src/. */
function importGraph(entry) {
    const seen = new Set();
    const walk = (file) => {
        if (seen.has(file)) return;
        seen.add(file);
        const source = fs.readFileSync(file, 'utf8');
        for (const m of source.matchAll(/^import[^'"]*['"](\.[^'"]+)['"]/gm)) {
            walk(path.resolve(path.dirname(file), m[1]));
        }
    };
    walk(entry);
    return [...seen].map((f) => path.basename(f));
}

test('the runner runs no interpreter: session.js and shim.js are not in its graph', () => {
    // "One interpreter per process" is why Game forks a worker. If anyone ever
    // imports Session here to save a process, the runner becomes the thing
    // that holds a VM and the whole split stops meaning anything. Asserted on
    // the import graph rather than left as a comment, and transitively, so an
    // indirect import is caught too.
    for (const entry of ['runner.js', 'channel.js', 'runner-main.js']) {
        const graph = importGraph(path.join(SRC, entry));
        assert.ok(!graph.includes('session.js'), `${entry} reaches session.js`);
        assert.ok(!graph.includes('shim.js'), `${entry} reaches shim.js`);
    }
    // The same walk must be able to see a real dependency, or it proves
    // nothing: runner.js does reach game.js, and game.js reaches snapshots.js.
    const graph = importGraph(path.join(SRC, 'runner.js'));
    assert.ok(graph.includes('game.js'), 'the walk missed a direct import');
    assert.ok(graph.includes('snapshots.js'), 'the walk missed a transitive import');
});
