/* JSON-RPC 2.0 over a newline-delimited byte stream.
 *
 * Hand-rolled on purpose: the wire format is small, specified and stable, and
 * an SDK would be a dependency whose releases we then track for a protocol
 * that is not going to move under us. The owner agreed with that lean on
 * 2026-12-15; AGENTS.md records it as agreed rather than ruled, so it is open
 * to being revisited on evidence.
 *
 * This file knows nothing about MCP and nothing about games. It frames
 * messages, routes them to handlers by name, and turns a thrown error into a
 * well-formed error response. Everything MCP-shaped lives above it.
 *
 * Two project rules bind hardest here, and both are about what must NOT come
 * out:
 *
 *   - Nothing but protocol messages may go to the output stream. Logging goes
 *     to stderr, which the spec explicitly allows and a client is told not to
 *     read as failure.
 *   - An error's `data` is never a caught value. In a project whose point is
 *     an unspoiled game, an exception carrying a room name or a recipe key
 *     into a client's log is the failure mode, so only a handler that builds
 *     an RpcError deliberately gets to attach anything at all.
 */

/** Codes from the JSON-RPC 2.0 specification. */
export const PARSE_ERROR = -32700;
export const INVALID_REQUEST = -32600;
export const METHOD_NOT_FOUND = -32601;
export const INVALID_PARAMS = -32602;
export const INTERNAL_ERROR = -32603;

/** An error a handler raises on purpose, with a code the caller should see. */
export class RpcError extends Error {
    /**
     * @param {number} code
     * @param {string} message  safe to show. Never interpolate game content.
     * @param {unknown} [data]  optional, and the only route by which anything
     *   beyond a message reaches the client. Deliberate by construction.
     */
    constructor(code, message, data) {
        super(message);
        this.name = 'RpcError';
        this.code = code;
        if (data !== undefined) this.data = data;
    }
}

/** True for a value that could be a JSON-RPC id: string, number, or absent. */
function usableId(value) {
    return typeof value === 'string' || typeof value === 'number' ? value : null;
}

/**
 * Validate the envelope. Returns null when it is a well-formed request or
 * notification, or an RpcError describing what is wrong with it.
 */
function envelopeFault(message) {
    if (Array.isArray(message)) {
        // The 2026-07-28 stdio binding says each message is a single request,
        // notification or response. Batching was in the 2025-03-26 revision
        // and is not in this one, so an array is simply not a message here.
        return new RpcError(INVALID_REQUEST, 'batched messages are not supported');
    }
    if (message === null || typeof message !== 'object') {
        return new RpcError(INVALID_REQUEST, 'a message must be a JSON object');
    }
    if (message.jsonrpc !== '2.0') {
        return new RpcError(INVALID_REQUEST, 'jsonrpc must be exactly "2.0"');
    }
    if (typeof message.method !== 'string' || message.method === '') {
        return new RpcError(INVALID_REQUEST, 'method must be a non-empty string');
    }
    if (message.params !== undefined
        && (message.params === null || typeof message.params !== 'object')) {
        return new RpcError(INVALID_PARAMS, 'params must be an object or an array');
    }
    return null;
}

/** The error object for a response, built so that `data` is never incidental. */
function errorBody(err) {
    if (err instanceof RpcError) {
        const body = { code: err.code, message: err.message };
        if (err.data !== undefined) body.data = err.data;
        return body;
    }
    // Any other throw: the code, a fixed message, and nothing of the value.
    // The handler's own message is deliberately dropped -- it may have been
    // built by string interpolation over game state.
    return { code: INTERNAL_ERROR, message: 'internal error' };
}

/**
 * Dispatch one parsed message against a table of handlers.
 *
 * @returns {Promise<object|null>} the response to write, or null for a
 *   notification, which never gets one even when it fails.
 */
export async function dispatch(message, methods, { log } = {}) {
    const fault = envelopeFault(message);
    if (fault) {
        const id = usableId(message?.id);
        // A malformed *notification* still gets no reply: without a usable id
        // there is nothing to correlate a response to.
        if (id === null && !Array.isArray(message)
            && message !== null && typeof message === 'object'
            && !('id' in message)) {
            return null;
        }
        return { jsonrpc: '2.0', id, error: errorBody(fault) };
    }

    const isNotification = !('id' in message);
    const id = usableId(message.id);
    const handler = methods[message.method];

    if (!handler) {
        if (isNotification) return null;
        return {
            jsonrpc: '2.0',
            id,
            error: errorBody(new RpcError(
                METHOD_NOT_FOUND, `no such method: ${message.method}`)),
        };
    }

    try {
        const result = await handler(message.params ?? {}, message);
        if (isNotification) return null;
        return { jsonrpc: '2.0', id, result: result ?? {} };
    } catch (err) {
        log?.(`${message.method} failed: ${err?.message ?? err}`);
        if (isNotification) return null;
        return { jsonrpc: '2.0', id, error: errorBody(err) };
    }
}

/**
 * Split a stream of bytes into messages and answer each one.
 *
 * Wire format: one JSON value per line, UTF-8, no embedded newlines -- which
 * `JSON.stringify` gives for free, since it escapes them inside strings.
 *
 * @param {object} opts
 * @param {NodeJS.ReadableStream} opts.input
 * @param {NodeJS.WritableStream} opts.output   protocol messages only.
 * @param {Record<string, Function>} opts.methods
 * @param {(line: string) => void} [opts.log]   stderr, by convention.
 * @returns {{closed: Promise<void>}}
 */
export function serve({ input, output, methods, log }) {
    let pending = '';

    const write = (response) => {
        if (response) output.write(`${JSON.stringify(response)}\n`);
    };

    // Requests are answered in the order they resolve, not the order they
    // arrive: JSON-RPC correlates by id, and a slow turn must not hold up a
    // transcript read behind it. Each write is one whole line in one call,
    // which is what keeps two replies from interleaving.
    const handle = (line) => {
        let message;
        try {
            message = JSON.parse(line);
        } catch {
            write({ jsonrpc: '2.0', id: null, error: errorBody(
                new RpcError(PARSE_ERROR, 'invalid JSON')) });
            return;
        }
        dispatch(message, methods, { log }).then(write, (err) => {
            // dispatch() is not supposed to reject; if it ever does, say so on
            // stderr rather than dying silently mid-conversation.
            log?.(`dispatch threw: ${err?.message ?? err}`);
        });
    };

    input.setEncoding('utf8');
    input.on('data', (chunk) => {
        pending += chunk;
        let cut;
        while ((cut = pending.indexOf('\n')) !== -1) {
            const line = pending.slice(0, cut).trim();
            pending = pending.slice(cut + 1);
            if (line) handle(line);
        }
    });

    const closed = new Promise((resolve) => {
        input.on('end', () => {
            // A trailing line with no newline is still a message.
            const last = pending.trim();
            pending = '';
            if (last) handle(last);
            resolve();
        });
    });

    return { closed };
}
