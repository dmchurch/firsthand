/* Turn snapshots: undo that is a restore, not a rewind.
 *
 * A Glulx VM has an undo stack, but it is shallow and must be counted
 * backwards -- "undo three times" rather than "go back to turn 143". Since
 * the interpreter already produces a complete state snapshot whenever it
 * blocks for input, we keep those instead. Undo becomes a lookup, depth is
 * bounded only by storage, and nothing can fall off the end unnoticed.
 *
 * Not every turn is worth keeping. Walking into a room you have already seen,
 * with nothing else changed, produces a state identical in every way that
 * matters. Those turns still get a number -- the numbering has to be
 * continuous or "go back to 143" stops meaning anything -- but no snapshot.
 * Asking for one lands on the nearest kept snapshot at or before it, and the
 * answer says so rather than pretending.
 */

export class SnapshotStore {
    /**
     * @param {object} [opts]
     * @param {number} [opts.keep]  how many snapshots to retain; older ones
     *   are dropped oldest-first. The first is never dropped, so the start of
     *   the game stays reachable.
     */
    constructor({ keep = Infinity } = {}) {
        this.keep = keep;
        /** @type {Map<number, unknown>} turn number -> snapshot */
        this.byTurn = new Map();
        this.skipped = new Set();
    }

    get size() { return this.byTurn.size; }
    get turns() { return [...this.byTurn.keys()].sort((a, b) => a - b); }

    /**
     * Offer a snapshot for a turn.
     * @param {number} turn
     * @param {unknown} snapshot
     * @param {boolean} worthKeeping  did this turn produce anything? See
     *   diffStates().anythingNew in journal.js.
     * @returns {boolean} whether it was kept
     */
    record(turn, snapshot, worthKeeping) {
        // The first turn is always kept: it is the only way back to the start.
        if (!worthKeeping && this.byTurn.size > 0) {
            this.skipped.add(turn);
            return false;
        }
        this.byTurn.set(turn, snapshot);
        this.#prune();
        return true;
    }

    #prune() {
        if (this.byTurn.size <= this.keep) return;
        const ordered = this.turns;
        // Keep the first, drop from the oldest after it.
        for (let i = 1; i < ordered.length && this.byTurn.size > this.keep; i++) {
            this.byTurn.delete(ordered[i]);
        }
    }

    /** Is there a snapshot for exactly this turn? */
    has(turn) { return this.byTurn.has(turn); }

    /**
     * The snapshot to use when asked to go back to `turn`.
     * @returns {{turn: number, snapshot: unknown, exact: boolean,
     *            reason: string|null} | null}
     */
    nearestAtOrBefore(turn) {
        if (this.byTurn.has(turn)) {
            return { turn, snapshot: this.byTurn.get(turn), exact: true, reason: null };
        }
        const candidates = this.turns.filter((t) => t < turn);
        if (!candidates.length) {
            return null;
        }
        const found = candidates[candidates.length - 1];
        const reason = this.skipped.has(turn)
            ? 'that turn changed nothing, so no snapshot was taken'
            : 'that snapshot has been dropped to stay within the retention limit';
        return { turn: found, snapshot: this.byTurn.get(found), exact: false, reason };
    }

    /** The earliest turn still reachable. */
    get earliest() { return this.turns[0] ?? null; }
}

/**
 * Wrap a Dialog so that the interpreter's autosave goes to a callback
 * instead of the filesystem, and its autorestore can be answered from one.
 *
 * Quixe calls Dialog.autosave_write when it blocks for input, which is
 * exactly a turn boundary, and reads once during VM setup. Everything else
 * is passed through to the real Dialog so that ordinary game saves still
 * write real, portable files.
 */
export function captureAutosave(dialog, { onWrite, onRead }) {
    return new Proxy(dialog, {
        get(target, prop, receiver) {
            if (prop === 'autosave_write') {
                return (signature, snapshot) => onWrite(signature, snapshot);
            }
            if (prop === 'autosave_read') {
                return (signature) => (onRead ? onRead(signature) : null);
            }
            const value = Reflect.get(target, prop, receiver);
            return typeof value === 'function' ? value.bind(target) : value;
        },
    });
}
