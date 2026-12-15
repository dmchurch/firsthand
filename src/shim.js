/* Just enough browser for a Glk interpreter to believe in.
 *
 * Quixe and GlkOte are browser libraries. They want a window, a document, a
 * localStorage and a jQuery. None of those need to work properly here: the
 * display layer is ours and never touches the DOM, so the stubs exist to get
 * through load rather than to be used.
 *
 * Modelled on quixe@0.3.3 by Lars Gregori (MIT), which established that this
 * much is enough. Where it differs: storage is in memory rather than written
 * as files into the working directory, and there is no XMLHttpRequest, since
 * we hand the interpreter its story as bytes instead of letting it fetch.
 *
 * These are process-wide globals, so one interpreter per process. If
 * concurrent sessions are ever wanted, this is the file that has to become a
 * node:vm context instead.
 */

let installed = false;

/** Install the globals. Safe to call more than once. */
export function installBrowserShim() {
    if (installed) return;
    installed = true;

    const storage = new Map();

    const win = globalThis.window ?? {};
    globalThis.window = win;
    win.console = console;

    const doc = {
        createElement: () => ({ firstChild: {}, style: {}, appendChild() {} }),
        getElementById: () => null,
        addEventListener() {},
    };
    globalThis.document = win.document = doc;

    // Node >= 21 defines navigator itself, getter-only, and it already has a
    // userAgent. Only fill it in when it is genuinely absent.
    if (!globalThis.navigator) {
        Object.defineProperty(globalThis, 'navigator', {
            value: { userAgent: 'Node.js' }, configurable: true, writable: true,
        });
    }
    win.navigator = globalThis.navigator;

    win.localStorage = globalThis.localStorage = {
        getItem: (k) => (storage.has(k) ? storage.get(k) : null),
        setItem: (k, v) => void storage.set(k, String(v)),
        removeItem: (k) => void storage.delete(k),
        key: (i) => [...storage.keys()][i] ?? null,
        clear: () => void storage.clear(),
        get length() { return storage.size; },
    };

    // A jQuery-shaped object that does nothing successfully. The loader uses
    // it to find a place to live; our display layer gives it nowhere, which
    // is fine because it never draws.
    const chainable = () => {
        const self = {
            length: 1,
            append: () => self, prepend: () => self, html: () => self,
            text: () => '', attr: () => self, css: () => self,
            addClass: () => self, removeClass: () => self,
            find: () => self, children: () => [], on: () => self,
            off: () => self, remove: () => self, empty: () => self,
            get: () => undefined, each: () => self,
        };
        return self;
    };
    const jq = () => chainable();
    jq.ajax = () => { throw new Error('firsthand does not fetch; pass story bytes'); };
    globalThis.$ = win.$ = globalThis.jQuery = win.jQuery = jq;
}

/** True once the shim has been installed in this process. */
export const shimInstalled = () => installed;
