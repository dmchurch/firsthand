/* Where the runner keeps things, which is never inside this repository.
 *
 * AGENTS.md, "Nothing a game needs may live in the tree": playing a particular
 * commercial game must never require adding anything un-checked-in here, and
 * the reason generalises past git -- `tar`, `zip`, `rsync`, a backup sweep,
 * `npm pack`, a Docker COPY. The tree is what gets copied, so an ignore rule
 * protects the commit and nothing else.
 *
 * The hazard this file exists to remove is not malice, it is a default. Every
 * `npm` command runs with the repository root as the working directory, so
 * anything that writes to a relative path writes into the tree. This module is
 * the only place that answers "where does state go", and it **refuses** to
 * answer with a path inside the package. Forbidden would not be enough:
 * a defect persists wherever a call can succeed while being wrong.
 *
 * Two deliberate non-features:
 *
 *   - **It does not create anything on import.** Computing a path and making a
 *     directory are separate calls, so tests can exercise the first without
 *     touching a real machine's state.
 *   - **It reads the environment it is handed.** `env` and `platform` are
 *     parameters with live defaults, which is what makes every branch below
 *     testable on one machine.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** This package's own directory. Nothing may be written under it. */
export const PACKAGE_ROOT = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)), '..');

/** The variable that overrides everything, for a user who wants it elsewhere. */
export const OVERRIDE = 'FIRSTHAND_STATE';

/** Is `child` the same path as `parent`, or inside it? */
function isInside(parent, child) {
    const rel = path.relative(parent, child);
    // Empty means identical. A `..` prefix means it escaped. An absolute
    // result means different drives on Windows, which is also outside.
    if (rel === '') return true;
    return !rel.startsWith('..') && !path.isAbsolute(rel);
}

/**
 * The directory the runner owns, as an absolute path. Creates nothing.
 *
 * Order: an explicit override, then the platform's usual place for state that
 * is not a cache and not a config.
 *
 * @param {object} [opts]
 * @param {Record<string, string|undefined>} [opts.env]
 * @param {string} [opts.platform]  as `process.platform`.
 * @returns {string}
 * @throws if the result would be inside this package.
 */
export function stateRoot({ env = process.env, platform = process.platform } = {}) {
    const chosen = pick(env, platform);
    const root = path.resolve(chosen);

    if (isInside(PACKAGE_ROOT, root)) {
        throw new Error(
            'refusing a state directory inside the firsthand package '
            + '(nothing a game needs may live in the tree; see AGENTS.md). '
            + `Set ${OVERRIDE} to a path outside it.`);
    }
    return root;
}

function pick(env, platform) {
    const override = env[OVERRIDE];
    if (override && override.trim() !== '') return override;

    const home = env.HOME || env.USERPROFILE || os.homedir();

    if (platform === 'win32') {
        // LOCALAPPDATA rather than APPDATA: this is machine-local state, not
        // something to follow a roaming profile around.
        const local = env.LOCALAPPDATA;
        if (local && local.trim() !== '') return path.join(local, 'firsthand');
        return path.join(home, 'AppData', 'Local', 'firsthand');
    }

    // XDG's state directory, which is the one for data that persists but is
    // neither configuration nor a cache -- logs, histories, saved sessions.
    // Used on macOS too, deliberately: ~/Library/Application Support is the
    // native answer there, and one predictable path across every POSIX host
    // is worth more here than matching each platform's convention. Revisit if
    // a macOS user minds.
    const xdg = env.XDG_STATE_HOME;
    if (xdg && xdg.trim() !== '') return path.join(xdg, 'firsthand');
    return path.join(home, '.local', 'state', 'firsthand');
}

/** Where one game's files live, under the root. */
export function gameDir(gameId, opts) {
    if (typeof gameId !== 'string' || !/^[A-Za-z0-9_-]+$/.test(gameId)) {
        // A handle reaches this from a client, so it is the one argument here
        // that an attacker controls. Anything that is not plainly a handle is
        // refused rather than sanitised, because sanitising invites a next
        // case. The message names no value: an id could be a capability.
        throw new Error('game id must be one or more of [A-Za-z0-9_-]');
    }
    return path.join(stateRoot(opts), 'games', gameId);
}

/**
 * Make a directory, and every parent, if it is not already there.
 * Separate from computing the path on purpose: see the header.
 */
export function ensure(dir) {
    fs.mkdirSync(dir, { recursive: true });
    return dir;
}
