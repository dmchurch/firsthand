/* The internal protocol between a front end and the runner.
 *
 * AGENTS.md says the framing is `src/rpc.js` ("the spec's own stdio page says
 * the format works unchanged over sockets, and `serve({input, output})` takes
 * streams") and that the channel is versioned from the start. It does not say
 * what the methods are called or what they carry; that vocabulary is decided
 * here and the decision is reported, not hidden.
 *
 * **The version rides on every request, not on a handshake.** Two reasons, and
 * the second is the one that matters. The MCP side of this project deliberately
 * has no handshake -- the 2026-07-28 revision carries version and identity as
 * per-request metadata -- so a handshake here would be the one place in the
 * system where a connection means something, which is exactly the property
 * AGENTS.md spent the runner section removing. And a connection that carries
 * state is a connection a disposable server cannot cycle freely.
 *
 * Exact match, both versions named in the refusal. A negotiating handshake can
 * come later; the field cannot.
 *
 * These method names are deliberately **not** the MCP tool names. The MCP
 * surface is a contract with a client; this is a contract between two of our
 * own programs, and conflating them would make a change to either look like a
 * change to both.
 */
import { INVALID_PARAMS, RpcError } from './rpc.js';
import { BadArgument, NoSuchGame } from './runner.js';

/** Bump on any change a peer could notice. Exact match is required. */
export const CHANNEL_VERSION = '1';

/* Codes outside JSON-RPC's reserved -32768..-32000, as AGENTS.md requires of
 * the custom ones. Low positive numbers are ours and cannot be mistaken for
 * either a JSON-RPC code or an MCP one. */
export const CHANNEL_MISMATCH = 1001;
export const NO_SUCH_GAME = 1002;

/** Pull the version off a request and refuse anything that is not ours. */
export function checkVersion(params) {
    const got = params?.channel;
    if (got === CHANNEL_VERSION) return;
    throw new RpcError(
        CHANNEL_MISMATCH,
        // Both versions in the message as well as in `data`: a human reading a
        // log should not have to parse JSON to learn which half to upgrade.
        `channel version mismatch: this runner speaks ${CHANNEL_VERSION}`
        + `, the caller asked for ${got === undefined ? '(none)' : String(got)}`,
        { expected: CHANNEL_VERSION, received: got ?? null },
    );
}

/** Turn a runner-level failure into a protocol-level one, carrying no content. */
function translate(err) {
    if (err instanceof NoSuchGame) {
        return new RpcError(NO_SUCH_GAME, 'no such game');
    }
    if (err instanceof RpcError) return err;
    // Argument complaints are the one kind whose text may go out: a caller can
    // act on them, and they are written by hand rather than built from game
    // state. Recognised by **type**, not by matching the message -- an earlier
    // version tested `/^(open needs|play needs|undo needs)/`, so renaming a
    // message in runner.js would have silently downgraded the reply to a bare
    // internal error with nothing failing to report it.
    if (err instanceof BadArgument) {
        return new RpcError(INVALID_PARAMS, err.message);
    }
    // Anything else keeps rpc.js's behaviour: -32603, fixed message, no data.
    return err;
}

/**
 * The method table, bound to one runner.
 *
 * Every method checks the version first. There is no exemption for a liveness
 * probe: a peer speaking the wrong version should learn that from the first
 * thing it says, not from the second.
 */
export function methodsFor(runner) {
    const guard = (fn) => async (params = {}) => {
        checkVersion(params);
        try {
            return await fn(params);
        } catch (err) {
            throw translate(err);
        }
    };

    return {
        /** Liveness and identity. Answers "is a runner there, and whose?" */
        'runner/hello': guard(async () => ({
            channel: CHANNEL_VERSION,
            pid: process.pid,
            games: runner.size,
            ttlMs: runner.ttlMs,
        })),

        'game/open': guard(async (p) => runner.open({ story: p.story })),
        'game/attach': guard(async (p) => runner.attach(p.gameId)),
        'game/play': guard(async (p) => runner.play(p.gameId, p.line)),
        'game/event': guard(async (p) => runner.event(p.gameId, p.value)),
        'game/undo': guard(async (p) => runner.undo(p.gameId, p.turn)),
        'game/transcript': guard(async (p) => runner.transcript(p.gameId, {
            from: p.from, to: p.to, tail: p.tail,
        })),
        'game/close': guard(async (p) => runner.close(p.gameId)),
        'game/list': guard(async () => ({ games: runner.list() })),
    };
}
