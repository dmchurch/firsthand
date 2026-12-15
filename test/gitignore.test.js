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
import fs from 'node:fs';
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

/* An ignored file is not an absent file.
 *
 * A real gamedefs.js copied into fixtures/ can no longer be committed -- and
 * still sits in the working tree, where a plain `grep -r` will read it
 * without anyone deciding to open anything. The same rules would also hide
 * an adapter file of our own named hooks.js, with no warning at all.
 *
 * So: fail if one is there, and say where. The path only. If this ever trips
 * on a file of ours, the answer is to rename ours, not to relax the rule.
 */
const FORBIDDEN_NAMES = new Set(['recipes.js', 'gamedefs.js', 'mapdefs.js', 'hooks.js']);
const SKIP_DIRS = new Set(['.git', 'node_modules', 'fixtures']);

function* walk(dir, rel = '') {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const here = rel ? `${rel}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
            if (SKIP_DIRS.has(entry.name)) {
                // fixtures/ is scanned separately: it is the likeliest
                // landing place and the one we most want to know about.
                if (entry.name === 'fixtures') yield* walk(path.join(dir, entry.name), here);
                continue;
            }
            yield* walk(path.join(dir, entry.name), here);
        } else if (FORBIDDEN_NAMES.has(entry.name)) {
            yield here;
        }
    }
}

test('no publisher data file is sitting in the working tree', () => {
    const found = [...walk(ROOT)];
    assert.deepEqual(found, [],
        'a file with a publisher data name is present. Ignored is not absent: '
        + 'a plain grep still reads it. Move or rename it.');
});
