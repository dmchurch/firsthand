/* The journal: what the player knows, and nothing else.
 *
 * Deluxe-interface games keep their discovered formulae, rituals and facts
 * in the VM's object tree, and a host reads them out each turn. The host
 * therefore holds the game's *complete* list of entries in order to display
 * any of them — which means the host is one bug away from showing a player
 * something they haven't earned.
 *
 * So that is the thing this module makes hard. `Journal` holds the full
 * definitions and will not hand out an entry that the current state does not
 * mark as known. Asking for one is an error, not an empty string: a mistake
 * should be loud at the point it happens, not silently become a spoiler.
 */

export class UndiscoveredError extends Error {
    constructor(kind, key) {
        super(`refusing to reveal an undiscovered ${kind}` +
            ` (the player has not found this one yet)`);
        this.name = 'UndiscoveredError';
        this.kind = kind;
        // Deliberately not the key, so the mistake can't leak through a log.
        this.keyWithheld = true;
    }
}

/** The kinds of entry a state object reports, and where their strings live. */
const KINDS = {
    room: { from: 'rooms', title: 'rooms_title', desc: null },
    formula: { from: 'formulas', title: 'formulas_title', desc: 'formulas_desc' },
    ritual: { from: 'rituals', title: 'rituals_title', desc: 'rituals_desc' },
    fact: { from: 'tidbits', title: 'facts_title', desc: 'facts_desc' },
};

const EMPTY = {
    room_addr: null, formulas: [], rituals: [], neverdone: [], tidbits: [],
    rooms: [], misc: {},
};

/**
 * Pick the variant of a key that the current flags select. Keys may carry
 * `+suffix` variants, chosen by story flags, so one entry reads differently
 * as the game moves.
 *
 * **The first set flag with a matching variant wins**, flags taken in sorted
 * order. An earlier comment here claimed "most specific wins", which the code
 * never did; sorting at least makes the choice deterministic rather than
 * dependent on how the state object happened to be built.
 *
 * What a real game does when two flags both match is unknown, and worth
 * finding out before an adapter relies on it. Until then this is a guess that
 * knows it is one.
 */
function resolveVariant(table, key, misc) {
    for (const flag of Object.keys(misc ?? {}).sort()) {
        if (!misc[flag]) continue;
        const variant = `${key}+${flag}`;
        if (variant in table) return variant;
    }
    return key;
}

export class Journal {
    /**
     * @param defs  the game's definitions: { recipes, switchRooms, ... }
     */
    constructor(defs) {
        this.defs = defs;
        this.state = { ...EMPTY };
    }

    /** Take a fresh state object from the host's per-turn memory read. */
    update(state) {
        const previous = this.state;
        this.state = { ...EMPTY, ...state };
        return diffStates(previous, this.state);
    }

    /** The keys of a given kind that the player has actually discovered. */
    known(kind) {
        const spec = KINDS[kind];
        if (!spec) throw new Error(`unknown journal kind: ${kind}`);
        if (kind === 'room') {
            // Rooms arrive as addresses; map them through to keys.
            return new Set((this.state.rooms ?? [])
                .map((addr) => this.defs.switchRooms[addr])
                .filter(Boolean));
        }
        if (kind === 'ritual') {
            // A ritual is known whether or not it has been performed.
            return new Set([...this.state.rituals, ...this.state.neverdone]);
        }
        return new Set(this.state[spec.from] ?? []);
    }

    /** True if the player has discovered this entry. */
    has(kind, key) {
        return this.known(kind).has(key);
    }

    /** The display title, or an error if the player hasn't earned it. */
    title(kind, key) {
        return this.#render(kind, key, KINDS[kind].title);
    }

    /** The description, or an error if the player hasn't earned it. */
    description(kind, key) {
        const field = KINDS[kind]?.desc;
        if (!field) throw new Error(`${kind} entries have no description`);
        return this.#render(kind, key, field);
    }

    /** Every discovered entry of a kind, as { key, title }. */
    list(kind) {
        return [...this.known(kind)]
            .map((key) => ({ key, title: this.title(kind, key) }))
            .sort((a, b) => a.title.localeCompare(b.title));
    }

    #render(kind, key, field) {
        if (!KINDS[kind]) throw new Error(`unknown journal kind: ${kind}`);
        if (!this.has(kind, key)) throw new UndiscoveredError(kind, key);
        const table = this.defs.recipes[field] ?? {};
        return table[resolveVariant(table, key, this.state.misc)];
    }
}

/**
 * What changed between two states. `anythingNew` is the question the
 * snapshot rule asks: a turn that only moves the player into a room they
 * have already seen, with nothing else altered, is not worth a save file.
 */
export function diffStates(before, after) {
    const a = { ...EMPTY, ...before };
    const b = { ...EMPTY, ...after };
    const added = (key) => b[key].filter((x) => !a[key].includes(x));

    const miscChanged = Object.keys({ ...a.misc, ...b.misc })
        .filter((k) => a.misc[k] !== b.misc[k]);

    const diff = {
        movedTo: a.room_addr !== b.room_addr ? b.room_addr : null,
        newRooms: added('rooms'),
        newFormulas: added('formulas'),
        newFacts: added('tidbits'),
        // A ritual becoming performed is news, so count both lists.
        newRituals: added('neverdone').filter((k) => !a.rituals.includes(k)),
        nowPerformed: added('rituals'),
        miscChanged,
    };

    diff.journalGained = [
        ...diff.newFormulas, ...diff.newFacts,
        ...diff.newRituals, ...diff.nowPerformed,
    ];
    diff.anythingNew = diff.journalGained.length > 0
        || diff.newRooms.length > 0
        || miscChanged.length > 0;
    return diff;
}
