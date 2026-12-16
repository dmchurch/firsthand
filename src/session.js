/* A running game, and the turns it produces.
 *
 * A Session owns one Glulx interpreter and exposes it as a sequence of turns:
 * you send a line, you get back the game's reply as markdown plus everything
 * structured that came with it. Nothing here knows about any particular game;
 * that is what an adapter is for.
 *
 * Turn boundaries. Glk is not request/response -- the interpreter runs until
 * it blocks for input, emitting whatever updates it likes on the way. So a
 * turn is "every update until the VM asks for something", which is also the
 * only moment at which the game's state is stable enough to read.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

import { Screen, turnToMarkdown } from './render.js';
import { installBrowserShim } from './shim.js';
import { SnapshotStore, captureAutosave } from './snapshots.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_QUIXE = path.join(HERE, '..', 'vendor', 'quixe', 'src');

const METRICS = {
    width: 800, height: 600,
    gridcharwidth: 8, gridcharheight: 16, gridmarginx: 0, gridmarginy: 0,
    buffercharwidth: 8, buffercharheight: 16, buffermarginx: 0, buffermarginy: 0,
    graphicsmarginx: 0, graphicsmarginy: 0,
    outspacingx: 0, outspacingy: 0, inspacingx: 0, inspacingy: 0,
};

let cached = null;

/* The interpreter libraries are singletons reached through globals, so a
 * process hosts one game. Starting a second silently wedges the first --
 * a hang, which is the worst way to learn this. So: say so, immediately.
 *
 * The scaling answer is a child process per game rather than untangling the
 * globals; isolation is wanted anyway once sessions are long-lived. */
let live = null;

/**
 * Load the interpreter libraries. They are browser scripts with a CommonJS
 * escape hatch, and they find each other through globals at call time, so
 * they are put there. `vendor/package.json` is what makes `require` read them
 * as CommonJS at all; without it the escape hatch fails silently.
 */
function loadQuixe(root = DEFAULT_QUIXE) {
    if (cached) return cached;
    const require = createRequire(import.meta.url);
    const at = (...p) => require(path.join(root, ...p));

    const { GiDispaClass } = at('quixe', 'gi_dispa.js');
    // gi_blorb.js lives under glkote/, not quixe/ -- the same counterintuitive
    // split that hides gi_load.js under quixe/. It exports only a class.
    const { BlorbClass } = at('glkote', 'gi_blorb.js');
    const parts = {
        Quixe: at('quixe', 'quixe.js').Quixe,
        Glk: at('glkote', 'glkapi.js').Glk,
        GiDispa: new GiDispaClass(),
        GiLoad: at('quixe', 'gi_load.js').GiLoad,
        Dialog: at('glkote', 'dialog.js').Dialog,
        Blorb: new BlorbClass(),
    };
    for (const [name, value] of Object.entries(parts)) {
        if (!value) throw new Error(`quixe: ${name} failed to load from ${root}`);
        globalThis[name] = globalThis.window[name] = value;
    }
    cached = parts;
    return parts;
}

/** The display layer. It draws nothing; it collects. */
class CaptureGlkOte {
    constructor(parts) {
        this.parts = parts;
        this.iface = null;
        this.generation = 0;
        this.batch = [];
        this.waiting = null;
    }

    /** Resolve the pending turn once the VM blocks for input. */
    #settle(update) {
        const wants = (update.input ?? []).length > 0 || update.specialinput;
        if (!this.waiting) return;
        if (wants || update.disable) {
            const { resolve } = this.waiting;
            this.waiting = null;
            resolve({ updates: this.batch, last: update });
            this.batch = [];
        }
    }

    turn() {
        return new Promise((resolve, reject) => {
            this.waiting = { resolve, reject };
        });
    }

    accept(event) {
        this.iface.accept({ gen: this.generation, ...event });
    }

    // --- the GlkOte interface the interpreter expects ---

    init(iface) {
        this.iface = iface;
        iface.accept({ type: 'init', gen: 0, metrics: METRICS });
    }

    update(arg) {
        if (typeof arg.gen === 'number') this.generation = arg.gen;
        this.batch.push(arg);
        this.#settle(arg);
    }

    /** The channel a game's own UI uses to act without going through the
     *  parser: a custom event carrying a value the game understands. */
    extevent(value) {
        this.accept({ type: 'external', value });
    }

    getinterface() { return this.iface; }

    /** Newer Quixe asks for libraries by name rather than reaching for
     *  globals. Omitting this fails deep inside VM startup. */
    getlibrary(name) {
        switch (name) {
            // Quixe reaches Dialog through here, not through the options it
            // was given, so this must be the wrapped one or the autosave
            // interception is silently bypassed.
            case 'Dialog': return this.dialog ?? this.parts.Dialog;
            case 'GiDispa': return this.parts.GiDispa;
            case 'GiLoad': return this.parts.GiLoad;
            case 'Blorb': return this.parts.Blorb;
            default: return null;
        }
    }

    getdomcontext() { return undefined; }
    setdomcontext() {}
    save_allstate() { return {}; }
    log() {}
    warning(err) { this.onwarning?.(err); }
    error(err) { this.onerror?.(err); }
}

export class Session {
    /**
     * Start a game.
     * @param {object} opts
     * @param {string} [opts.story]  path to a .ulx / .gblorb
     * @param {Uint8Array} [opts.bytes]  the story, if already in hand
     * @param {string} [opts.quixe]  path to vendor/quixe/src
     * @param {(turn, previous) => boolean} [opts.worthKeeping]  whether a
     *   turn deserves a snapshot. Layer 1 cannot tell a meaningful turn from
     *   an empty one -- that needs a game's own notion of state -- so the
     *   default keeps everything and an adapter narrows it.
     * @param {number} [opts.keep]  snapshot retention limit.
     * @param {unknown} [opts.restoreFrom]  a snapshot from a previous session
     *   to resume from. The interpreter asks for one during setup, so this is
     *   the only moment it can be supplied -- and since a process hosts one
     *   VM, resuming is always a new process. That is what makes "undo to turn
     *   143" a restore rather than a rewind.
     * @param {string} [opts.expectSignature]  refuse to start unless the
     *   story's signature matches. A snapshot is only meaningful against the
     *   exact build it came from.
     * @param {(turn: number, snapshot: unknown) => void} [opts.onSnapshot]
     *   hand each snapshot straight out instead of retaining it. For a worker
     *   process whose parent keeps the history: a snapshot runs tens of
     *   kilobytes, so storing them in both places is a waste that grows with
     *   every turn.
     */
    static async start({
        story, bytes, quixe, worthKeeping, keep, restoreFrom, expectSignature,
        onSnapshot,
    } = {}) {
        if (live) {
            throw new Error(
                'a Session is already running in this process, and the ' +
                'interpreter is a singleton. Use one process per game, or ' +
                'call end() first.');
        }
        installBrowserShim();
        const parts = loadQuixe(quixe);
        const image = bytes ?? new Uint8Array(fs.readFileSync(story));

        const glkote = new CaptureGlkOte(parts);
        const session = new Session(glkote, {
            story: story ?? null,
            worthKeeping: worthKeeping ?? (() => true),
            onSnapshot: onSnapshot ?? null,
        });
        session.snapshots = new SnapshotStore({ keep });

        // Quixe autosaves when the VM blocks for input -- which is exactly a
        // turn boundary -- and hands the snapshot to Dialog. Intercepting
        // that gives us a complete VM state per turn for free: no file, and
        // no game turn spent on it. Everything else passes through, so an
        // in-game `save` still writes a real, portable file.
        // Set before load_run, because the interpreter asks for an autosave
        // during setup and never again.
        session.restoreFrom = restoreFrom ?? null;

        const dialog = captureAutosave(parts.Dialog, {
            onWrite: (signature, snapshot) => {
                session.signature = signature;
                session.pendingSnapshot = snapshot;
            },
            // The interpreter hands us the story's signature here, during
            // setup, which is the only moment early enough to refuse. A
            // snapshot is meaningful only against the build it came from, and
            // a game's own interface data is keyed to one build too -- every
            // room address changes when the game updates. Loud beats subtly
            // wrong, so this throws rather than quietly starting fresh.
            onRead: (signature) => {
                session.signature = signature;
                if (expectSignature && signature !== expectSignature) {
                    throw new Error(
                        'story signature does not match the one this snapshot '
                        + 'was taken from; the game build has changed');
                }
                return session.restoreFrom ?? null;
            },
        });
        glkote.dialog = dialog;

        const first = glkote.turn();
        parts.GiLoad.load_run({
            GlkOte: glkote,
            GiDispa: parts.GiDispa,
            Dialog: dialog,
            // Without this a Blorb-wrapped story dies at load with "no
            // BlorbClass is available". A bare .ulx never needs it, which is
            // why only the conformance shelf caught it.
            Blorb: parts.Blorb,
            do_vm_autosave: true,
            set_page_title: false,
            exit_warning: null,
            use_query_story: false,
        }, image, { format: 'array' });

        live = session;
        session.#record(await first, null);
        return session;
    }

    /** Release the process's single interpreter slot. The VM itself cannot
     *  be torn down, so this only permits a fresh start in a fresh process;
     *  it exists so tests and callers can be explicit. */
    end() {
        if (live === this) live = null;
    }

    #glkote;
    #screen = new Screen();
    #turns = [];
    #meta;

    constructor(glkote, meta) {
        this.#glkote = glkote;
        this.#meta = meta;
    }

    #record({ updates, last }, command) {
        let markdown = '';
        let status = null;
        let input = null;
        for (const u of updates) {
            const folded = this.#screen.apply(u);
            if (folded.markdown) markdown += (markdown ? '\n\n' : '') + folded.markdown;
            if (folded.status != null) status = folded.status;
            input = folded.input ?? input;
        }
        const turn = {
            number: this.#turns.length,
            command,
            markdown,
            status,
            input,
            generation: this.#glkote.generation,
            specialinput: last.specialinput ?? null,
            over: !input && !last.specialinput,
        };
        const previous = this.#turns[this.#turns.length - 1] ?? null;
        this.#turns.push(turn);

        if (this.pendingSnapshot !== undefined && this.pendingSnapshot !== null) {
            if (this.#meta.onSnapshot) {
                // Hand it out and keep nothing: the caller owns the history.
                this.#meta.onSnapshot(turn.number, this.pendingSnapshot);
                turn.snapshot = true;
            } else {
                const keepIt = this.#meta.worthKeeping(turn, previous);
                turn.snapshot = this.snapshots.record(
                    turn.number, this.pendingSnapshot, keepIt);
            }
            this.pendingSnapshot = null;
        } else {
            turn.snapshot = false;
        }
        return turn;
    }

    /** Send a line of input. Resolves when the game next wants something. */
    async send(line) {
        const previous = this.current;
        if (!previous?.input) throw new Error('the game is not waiting for input');
        const settled = this.#glkote.turn();
        this.#glkote.accept({
            type: previous.input.type === 'char' ? 'char' : 'line',
            window: previous.input.id,
            value: line,
        });
        return this.#record(await settled, line);
    }

    /** Send the game's own out-of-band event, for interfaces that have one. */
    async sendEvent(value) {
        const settled = this.#glkote.turn();
        this.#glkote.extevent(value);
        return this.#record(await settled, null);
    }

    get current() { return this.#turns[this.#turns.length - 1] ?? null; }
    get turns() { return [...this.#turns]; }
    get story() { return this.#meta.story; }

    /** The whole session so far, as a markdown transcript. */
    transcript() {
        return this.#turns.map((t) => turnToMarkdown(t)).join('\n\n---\n\n');
    }
}
