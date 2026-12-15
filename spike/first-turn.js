/* A spike, not the design. Boot Quixe headlessly on a Glulx story file,
 * capture the first update object, send one command, capture the second.
 *
 * The browser shim is modelled on quixe@0.3.3 by Lars Gregori (MIT), which
 * showed that faking window/document/XHR/jQuery is enough to load Quixe
 * under Node. Its GlkOte stub is replaced here: we want the whole update
 * object, every window, and the hooks the stub leaves out.
 *
 *   node spike/first-turn.js <story.ulx> [command]
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { Screen, turnToMarkdown } from '../src/render.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const QUIXE = path.join(HERE, '..', 'vendor', 'quixe', 'src');
const require = createRequire(import.meta.url);

const story = process.argv[2];
const command = process.argv[3] ?? 'look';
if (!story) {
    console.error('usage: node spike/first-turn.js <story.ulx> [command]');
    process.exit(2);
}

// ---------------------------------------------------------------- the shim

const storage = new Map();

global.window = {};
global.window.console = console;
global.document = global.window.document = {
    createElement: () => ({ firstChild: {} }),
};
// Node >=21 defines navigator itself, getter-only, and it already carries a
// userAgent. Only fill it in if it's missing.
if (!globalThis.navigator) {
    Object.defineProperty(globalThis, 'navigator', {
        value: { userAgent: 'Node.js' }, configurable: true, writable: true,
    });
}
global.window.navigator = globalThis.navigator;
global.XMLHttpRequest = function () { this.overrideMimeType = true; };
global.window.localStorage = {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => void storage.set(k, v),
    removeItem: (k) => void storage.delete(k),
    key: () => { throw new Error('localStorage.key is not implemented'); },
    clear: () => void storage.clear(),
};

// gi_load reaches for jQuery to fetch the story and to find a DOM to live in.
// Enough of a stub to get through the load; a real DOM comes later if the
// game's own hooks need one.
const $stub = () => {
    const e = {
        length: 1,
        append() { return e; },
        html() { return e; },
        find() { return e; },
        children() { return []; },
        on() { return e; },
        attr() { return e; },
        css() { return e; },
        text() { return ''; },
        remove() { return e; },
    };
    return e;
};
global.$ = global.jQuery = $stub;
global.jQuery.ajax = (url, opt) => {
    // gi_load asks for the story as a binary string.
    try {
        opt.success(fs.readFileSync(url, 'binary'));
    } catch (err) {
        if (opt.error) opt.error(null, null, err.message);
        else throw err;
    }
};

// -------------------------------------------------------- capturing GlkOte

const METRICS = {
    width: 800, height: 600,
    gridcharwidth: 8, gridcharheight: 16, gridmarginx: 0, gridmarginy: 0,
    buffercharwidth: 8, buffercharheight: 16, buffermarginx: 0, buffermarginy: 0,
    graphicsmarginx: 0, graphicsmarginy: 0,
    outspacingx: 0, outspacingy: 0, inspacingx: 0, inspacingy: 0,
};

let iface = null;        // the VM side: iface.accept(obj)
let generation = 0;      // the VM's generation counter, echoed back on input
const updates = [];      // every update object, in order
let onUpdate = null;     // resolver for the turn currently being awaited

const GlkOte = {
    init(i) {
        iface = i;
        i.accept({ type: 'init', gen: 0, metrics: METRICS });
    },
    update(arg) {
        generation = arg.gen ?? generation;
        updates.push(arg);
        if (onUpdate) { const r = onUpdate; onUpdate = null; r(arg); }
    },
    extevent(value) {
        iface.accept({ type: 'external', gen: generation, value });
    },
    getinterface: () => iface,
    // Newer Quixe asks the display layer for libraries by name instead of
    // reaching for globals. Dialog is the one it actually wants (saves,
    // file prompts); the rest are answered for completeness.
    getlibrary(name) {
        switch (name) {
            case 'Dialog': return parts.Dialog;
            case 'GiDispa': return parts.GiDispa;
            case 'GiLoad': return parts.GiLoad;
            case 'Blorb': return null;
            default: return null;
        }
    },
    getdomcontext: () => undefined,
    setdomcontext: () => undefined,
    save_allstate: () => ({}),
    log: () => {},
    warning: (e) => console.error('GlkOte warning:', e),
    error: (e) => console.error('GlkOte error:', e),
};
global.GlkOte = global.window.GlkOte = GlkOte;

const nextUpdate = () => new Promise((resolve) => { onUpdate = resolve; });

// ------------------------------------------------------------- load and go

// Each of these is a browser script with a CJS escape hatch bolted on
// (`try { exports.X = X } catch {}`), so under Node they export rather than
// landing on the global object. They find each other through globals at call
// time, so we put them there ourselves.
// gi_dispa exports only the class; the rest export a ready instance *and*
// their class, so sessions can be built per-game later rather than shared.
const { GiDispaClass } = require(path.join(QUIXE, 'quixe', 'gi_dispa.js'));
const parts = {
    Quixe: require(path.join(QUIXE, 'quixe', 'quixe.js')).Quixe,
    Glk: require(path.join(QUIXE, 'glkote', 'glkapi.js')).Glk,
    GiDispa: new GiDispaClass(),
    GiLoad: require(path.join(QUIXE, 'quixe', 'gi_load.js')).GiLoad,
    Dialog: require(path.join(QUIXE, 'glkote', 'dialog.js')).Dialog,
};
for (const [name, value] of Object.entries(parts)) {
    if (value === undefined) console.error(`!! ${name} did not export`);
    global[name] = global.window[name] = value;
}
const { GiLoad } = parts;

// We hand gi_load the bytes rather than letting it fetch a URL. That's both
// simpler here and the right shape for firsthand: file access stays ours.
const image = new Uint8Array(fs.readFileSync(story));

const describe = (u) => {
    const lines = [];
    lines.push(`gen ${u.gen}`);
    for (const w of u.windows ?? []) {
        lines.push(`  window ${w.id}  type=${w.type}  rock=${w.rock}` +
            (w.gridwidth ? `  ${w.gridwidth}x${w.gridheight}` : ''));
    }
    for (const c of u.content ?? []) {
        const runs = [];
        for (const line of c.text ?? []) {
            const bits = (line.content ?? []).map((x) =>
                typeof x === 'string' ? x : `${x.style}:${JSON.stringify(x.text)}`);
            runs.push((line.append ? '(cont) ' : '') + bits.join(' '));
        }
        for (const line of c.lines ?? []) {
            const bits = (line.content ?? []).map((x) =>
                typeof x === 'string' ? x : `${x.style}:${JSON.stringify(x.text)}`);
            runs.push(`[grid ${line.line}] ` + bits.join(' '));
        }
        lines.push(`  content for window ${c.id}:`);
        for (const r of runs) lines.push('    ' + r);
    }
    for (const i of u.input ?? []) {
        lines.push(`  input: window ${i.id} wants ${i.type}` +
            (i.hyperlink ? ' (+hyperlink)' : ''));
    }
    if (u.specialinput) lines.push(`  specialinput: ${JSON.stringify(u.specialinput)}`);
    return lines.join('\n');
};

const first = nextUpdate();
// GlkOte and GiDispa go in by option; gi_load would otherwise look for
// window.GlkOteClass and build its own DOM-bound one.
GiLoad.load_run({
    GlkOte, GiDispa: parts.GiDispa, Dialog: parts.Dialog,
    set_page_title: false, exit_warning: null, use_query_story: false,
}, image, { format: 'array' });
const u1 = await first;

const screen = new Screen();

console.log('=== first update ===');
console.log(describe(u1));
console.log('\n--- as markdown ---');
console.log(turnToMarkdown({ command: null, ...screen.apply(u1) }));

const lineWindow = (u1.input ?? []).find((i) => i.type === 'line');
if (!lineWindow) {
    console.log('\nno line input requested; stopping here.');
    process.exit(0);
}

const second = nextUpdate();
iface.accept({ type: 'line', gen: generation, window: lineWindow.id, value: command });
const u2 = await second;

console.log(`\n=== after "${command}" ===`);
console.log('\n--- as markdown ---');
console.log(turnToMarkdown({ command, ...screen.apply(u2) }));
process.exit(0);
