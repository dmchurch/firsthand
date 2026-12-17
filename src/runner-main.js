/* The runner as a process. Deliberately boring.
 *
 * AGENTS.md: "The runner stays boring -- a plain foreground process that logs
 * to stderr and exits on a signal. No service, no fork-to-daemon, no PID file.
 * Then a terminal, a scheduled task, the desktop app's background tasks or
 * `nohup` all work and none is required, which matters more here than usual
 * because this is developed on Windows and there is no systemd to assume."
 *
 * Run it:
 *
 *   node src/runner-main.js --listen \\.\pipe\firsthand          (Windows)
 *   node src/runner-main.js --listen /tmp/firsthand.sock         (elsewhere)
 *
 * There is no default address, which is the owner's ruling: finding the runner
 * is the user's business. An unguessable pipe name is then a capability, and a
 * default would quietly take that away.
 *
 * Verified on Windows on 2026-12-16, because the behaviour was assumed and
 * this project has a rule about that: a `\\.\pipe\` address accepts
 * `net.createServer().listen`, the socket is a duplex stream so `serve()`
 * takes it for both `input` and `output`, several clients connect at once, a
 * client may connect again after an earlier one closed, and a second listen on
 * the same name fails with `EADDRINUSE` -- so a pipe name cannot be stolen and
 * "is a runner already there?" has an answer.
 */
import fs from 'node:fs';
import net from 'node:net';
import { pathToFileURL } from 'node:url';

import { methodsFor } from './channel.js';
import { DEFAULT_TTL_MS, Runner } from './runner.js';
import { serve } from './rpc.js';

/** stderr, never stdout: the stdout of a runner belongs to nobody. */
const log = (line) => process.stderr.write(`[runner] ${line}\n`);

/** Minimal argument reading. A dependency for this would be absurd. */
export function parseArgs(argv) {
    const out = { listen: null, ttlMs: DEFAULT_TTL_MS, sweepMs: 30_000 };
    for (let i = 0; i < argv.length; i += 1) {
        const arg = argv[i];
        const next = () => {
            const v = argv[i + 1];
            if (v === undefined) throw new Error(`${arg} needs a value`);
            i += 1;
            return v;
        };
        if (arg === '--listen') out.listen = next();
        else if (arg === '--ttl-ms') out.ttlMs = Number(next());
        else if (arg === '--sweep-ms') out.sweepMs = Number(next());
        else throw new Error(`unknown argument: ${arg}`);
    }
    if (!out.listen) throw new Error('--listen <address> is required; there is no default');
    if (!Number.isFinite(out.ttlMs) || out.ttlMs <= 0) throw new Error('--ttl-ms must be positive');
    if (!Number.isFinite(out.sweepMs) || out.sweepMs <= 0) throw new Error('--sweep-ms must be positive');
    return out;
}

/**
 * Start listening. Exported so a test can drive a real socket without
 * spawning a process.
 */
export async function listen({ address, ttlMs = DEFAULT_TTL_MS, sweepMs = 30_000 }) {
    const runner = new Runner({ ttlMs, log });

    const server = net.createServer((sock) => {
        // A socket is duplex, so it is both halves of the channel. Errors are
        // swallowed to a log line: a client that vanishes mid-request is an
        // ordinary event here, not a reason to take the games down.
        sock.on('error', (err) => log(`connection error: ${err.code ?? err.message}`));
        serve({ input: sock, output: sock, methods: methodsFor(runner), log });
    });

    // On POSIX a socket is a file, and a crash leaves it behind; a stale one
    // makes listen fail with EADDRINUSE even though nothing is there. Windows
    // pipes are not files and need none of this.
    if (process.platform !== 'win32' && fs.existsSync(address)) {
        try {
            await new Promise((resolve, reject) => {
                const probe = net.connect(address)
                    .on('connect', () => { probe.end(); reject(new Error('live')); })
                    .on('error', () => resolve());
            });
            log('removing a socket file left behind by an earlier run');
            fs.unlinkSync(address);
        } catch {
            // Something answered: leave it alone and let listen() refuse.
        }
    }

    await new Promise((resolve, reject) => {
        server.once('error', (err) => {
            if (err.code === 'EADDRINUSE') {
                reject(new Error(`a runner is already listening on ${address}`));
            } else reject(err);
        });
        server.listen(address, resolve);
    });

    const sweep = setInterval(() => {
        runner.sweep().catch((err) => log(`sweep failed: ${err.message}`));
    }, sweepMs);
    // The sweep must not be the reason the process stays alive.
    sweep.unref();

    const stop = async () => {
        clearInterval(sweep);
        await new Promise((r) => server.close(r));
        const n = await runner.shutdown();
        log(`stopped; ${n} game(s) closed`);
    };

    return { server, runner, stop, address };
}

/* The entry point, only when run directly.
 *
 * `pathToFileURL` and not a hand-rolled `file://` + path: on Windows the
 * hand-rolled form yields `file://C:/...` where the real one is
 * `file:///C:/...`, so the comparison is false for ever and the runner starts,
 * prints nothing and exits. Checked on 2026-12-16 rather than reasoned about,
 * after writing the broken version first. */
const isMain = process.argv[1]
    && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
    let started;
    try {
        const args = parseArgs(process.argv.slice(2));
        started = await listen({
            address: args.listen, ttlMs: args.ttlMs, sweepMs: args.sweepMs,
        });
        log(`listening on ${args.listen}; idle timeout ${args.ttlMs} ms`);
    } catch (err) {
        log(`cannot start: ${err.message}`);
        process.exit(1);
    }

    for (const signal of ['SIGINT', 'SIGTERM']) {
        process.on(signal, () => {
            log(`${signal}: shutting down`);
            started.stop().then(() => process.exit(0), () => process.exit(1));
        });
    }
}
