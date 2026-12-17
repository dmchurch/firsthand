/* The state directory, and the one invariant AGENTS.md asks to be checkable.
 *
 * "So when persistence arrives, it arrives with an explicit out-of-tree root.
 * Not a default that happens to land in the working directory, which is the
 * repository root whenever anyone runs `npm` anything. The checkable form is a
 * test that lists the tree before and after a session that saves, and fails if
 * one file appeared."
 *
 * That test is at the bottom. The ones above it cover the branches, each with
 * a fabricated environment, so that every platform's answer is exercised on
 * whichever platform happens to be running.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { OVERRIDE, PACKAGE_ROOT, ensure, gameDir, stateRoot } from '../src/paths.js';

const posix = { HOME: '/home/someone' };
const windows = { USERPROFILE: 'C:\\Users\\Someone', LOCALAPPDATA: 'C:\\Users\\Someone\\AppData\\Local' };

test('an explicit override wins on every platform', () => {
    const tmp = path.join(os.tmpdir(), 'firsthand-override');
    for (const platform of ['win32', 'linux', 'darwin']) {
        const env = { ...posix, ...windows, [OVERRIDE]: tmp };
        assert.equal(stateRoot({ env, platform }), path.resolve(tmp));
    }
});

test('an override that is blank or whitespace is ignored, not obeyed', () => {
    // An empty variable is how a shell says "unset" by accident. Taking it
    // literally would resolve to the working directory -- the repository root
    // under every npm command, which is the exact failure this file prevents.
    for (const blank of ['', '   ']) {
        const root = stateRoot({ env: { ...posix, [OVERRIDE]: blank }, platform: 'linux' });
        assert.equal(root, path.resolve('/home/someone/.local/state/firsthand'));
    }
});

test('Windows uses LOCALAPPDATA, not APPDATA', () => {
    const env = { ...windows, APPDATA: 'C:\\Users\\Someone\\AppData\\Roaming' };
    const root = stateRoot({ env, platform: 'win32' });
    assert.match(root, /AppData[\\/]Local[\\/]firsthand$/);
    assert.ok(!/Roaming/.test(root), 'state should not follow a roaming profile');
});

test('Windows falls back under the profile when LOCALAPPDATA is missing', () => {
    const env = { USERPROFILE: 'C:\\Users\\Someone' };
    const root = stateRoot({ env, platform: 'win32' });
    assert.match(root, /AppData[\\/]Local[\\/]firsthand$/);
});

test('POSIX uses XDG_STATE_HOME when set, and ~/.local/state otherwise', () => {
    const withXdg = stateRoot({
        env: { ...posix, XDG_STATE_HOME: '/home/someone/.state' }, platform: 'linux' });
    assert.equal(withXdg, path.resolve('/home/someone/.state/firsthand'));

    const without = stateRoot({ env: posix, platform: 'linux' });
    assert.equal(without, path.resolve('/home/someone/.local/state/firsthand'));
});

test('macOS gets the same path as Linux, deliberately', () => {
    assert.equal(
        stateRoot({ env: posix, platform: 'darwin' }),
        stateRoot({ env: posix, platform: 'linux' }),
    );
});

test('a root inside the package is refused, including the package itself', () => {
    // The guard that matters. Forbidden is not enough; this has to fail.
    const inside = [
        PACKAGE_ROOT,
        path.join(PACKAGE_ROOT, 'state'),
        path.join(PACKAGE_ROOT, 'fixtures', 'saves'),
        path.join(PACKAGE_ROOT, 'src', '..', 'snapshots'),
    ];
    for (const candidate of inside) {
        assert.throws(
            () => stateRoot({ env: { [OVERRIDE]: candidate }, platform: process.platform }),
            /refusing a state directory inside/,
            `should refuse ${path.relative(PACKAGE_ROOT, candidate) || '.'}`,
        );
    }
});

test('a root beside the package is allowed', () => {
    // Outside is outside: a sibling directory is fine, and the check must not
    // be a prefix match that calls `firsthand-state` a child of `firsthand`.
    const sibling = `${PACKAGE_ROOT}-state`;
    assert.equal(
        stateRoot({ env: { [OVERRIDE]: sibling }, platform: process.platform }),
        path.resolve(sibling),
    );
});

test('a game id that is not plainly a handle is refused, and nothing is echoed', () => {
    const env = { [OVERRIDE]: path.join(os.tmpdir(), 'firsthand-ids') };
    const bad = ['..', 'a/b', 'a\\b', '', 'a b', 'a.b', '\u0000'];
    for (const id of bad) {
        assert.throws(() => gameDir(id, { env, platform: process.platform }), (err) => {
            assert.match(err.message, /game id must be/);
            // A handle can be a capability, so it must not reach a log.
            assert.ok(!err.message.includes(id) || id === '',
                'the error echoed the id it refused');
            return true;
        });
    }
    assert.match(
        gameDir('Ab9_-x', { env, platform: process.platform }),
        /games[\\/]Ab9_-x$/,
    );
});

/** Every path under the package, excluding the places churn legitimately lives. */
function treeSnapshot() {
    const skip = new Set(['.git', 'node_modules', 'vendor']);
    const found = [];
    const walk = (dir) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            if (skip.has(entry.name)) continue;
            const full = path.join(dir, entry.name);
            found.push(path.relative(PACKAGE_ROOT, full));
            if (entry.isDirectory()) walk(full);
        }
    };
    walk(PACKAGE_ROOT);
    return found.sort();
}

test('a session that writes state leaves the tree untouched', () => {
    // AGENTS.md asks for exactly this, and asks for it as a test rather than
    // as a promise. It runs today against the only thing that writes so far;
    // when the runner lands, its writes go through these same functions and
    // this test keeps covering them.
    const before = treeSnapshot();

    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'firsthand-state-'));
    try {
        const env = { [OVERRIDE]: tmp };
        const dir = ensure(gameDir('testgame', { env, platform: process.platform }));
        fs.writeFileSync(path.join(dir, 'commands.log'), 'north\nget all\n');
        fs.writeFileSync(path.join(dir, 'latest.json'), '{"turn":2}');

        assert.ok(fs.existsSync(path.join(dir, 'commands.log')), 'should have written');

        const after = treeSnapshot();
        assert.deepEqual(after, before,
            'writing state added or removed something inside the package');
    } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
    }
});
