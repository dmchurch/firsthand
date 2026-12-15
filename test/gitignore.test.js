/* The ignore rules are a safety mechanism, so they are tested like one.
 *
 * "Never vendor the game" is the project's second rule, and `.gitignore` is
 * the only thing enforcing it. A review found the rules were scoped to
 * `adapters/`, which left `fixtures/gamedefs.js` and `test/fixtures/
 * recipes.js` perfectly committable -- and copying a real file into a
 * fixtures folder "just to test the adapter" is the likeliest accident
 * there is. Asserted rather than assumed, from here on.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

/** git check-ignore exits 0 when a path is ignored, 1 when it is not. */
function isIgnored(p) {
    try {
        execFileSync('git', ['check-ignore', '-q', '--no-index', p],
            { cwd: ROOT, stdio: 'ignore' });
        return true;
    } catch (err) {
        if (err.status === 1) return false;
        throw err;
    }
}

const MUST_BE_IGNORED = [
    // Story files, wherever they land.
    'fixtures/glulxercise.ulx',
    'HadeanLands.ulx',
    'src/something.gblorb',
    'a/deep/path/game.z5',
    // A publisher's UI data, by the names it ships under, at any depth.
    'recipes.js',
    'fixtures/gamedefs.js',
    'test/fixtures/recipes.js',
    'adapters/hadean/mapdefs.js',
    'a/deep/path/hooks.js',
    // Play artifacts.
    'saves/turn-12.glkdata',
    'transcripts/session.md',
    'autosave.json',
    // Machine-local configuration.
    '.env',
    'config.local.json',
];

const MUST_NOT_BE_IGNORED = [
    'test/fixtures/fake-game-defs.js',   // the invented world is the point
    'src/journal.js',
    'src/session.js',
    'AGENTS.md',
    'package.json',
];

test('a publisher\'s data cannot be committed, wherever it is put', () => {
    for (const p of MUST_BE_IGNORED) {
        assert.equal(isIgnored(p), true,
            `${p} is committable, and must not be`);
    }
});

test('the project\'s own files are not swept up by the rules', () => {
    for (const p of MUST_NOT_BE_IGNORED) {
        assert.equal(isIgnored(p), false,
            `${p} is ignored, and must not be`);
    }
});

test('nothing resembling a publisher\'s data is actually tracked', () => {
    const tracked = execFileSync('git', ['ls-files'], { cwd: ROOT })
        .toString().split('\n').filter(Boolean);
    const forbidden = /(^|\/)(recipes|gamedefs|mapdefs|hooks)\.js$|\.(ulx|gblorb|blb|ulb|zblorb|z[1-8])$/;
    const found = tracked.filter((f) => forbidden.test(f));
    assert.deepEqual(found, [], 'these should never have been committed');
});
