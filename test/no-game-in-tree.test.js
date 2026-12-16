/* No commercial game in the working tree. Not even gitignored.
 *
 * `.gitignore` stops a story file being committed. It does nothing about one
 * sitting in the tree, where a plain `grep -r` will read it and where an agent
 * can point the interpreter at it and play the game it was supposed to be
 * building a tool for. "An ignored file is not an absent file" was a review's
 * finding about the four publisher-data filenames; this is the same finding
 * about the story itself.
 *
 * Two decisions worth knowing about:
 *
 * 1. **Detection is by magic bytes, not by extension.** A rule keyed to
 *    `*.gblorb` is defeated by renaming the file to `notes.dat`, which is not
 *    a hypothetical thing for an agent in a hurry to do. Glulx files begin
 *    "Glul"; Blorb files begin "FORM" with "IFRS" at offset 8.
 *
 * 2. **Exceptions are by content hash, not by filename.** The conformance
 *    shelf has to live here to be useful, so `test/known-story-files.json`
 *    lists what is allowed, and anything else that is really a story file
 *    fails. Hashing means a commercial game named `windowtest.ulx` does not
 *    get in on a borrowed name.
 *
 * Known gap, stated rather than papered over: Z-machine files carry no magic
 * number -- the first byte is a version between 1 and 8 -- so they cannot be
 * detected this way without false positives on half the binary files in any
 * tree. This test covers Glulx and Blorb. Infocom-era `.z3`/`.z5`/`.z8` are
 * ignored by `.gitignore` and nothing more.
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKIP = new Set(['.git', 'node_modules']);

const known = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'test', 'known-story-files.json'), 'utf8'),
);

/** "Glul" for a bare Glulx image; "FORM"..."IFRS" for a Blorb container. */
function storyKind(head) {
    if (head.length >= 4 && head.subarray(0, 4).toString('latin1') === 'Glul') {
        return 'glulx';
    }
    if (head.length >= 12
        && head.subarray(0, 4).toString('latin1') === 'FORM'
        && head.subarray(8, 12).toString('latin1') === 'IFRS') {
        return 'blorb';
    }
    return null;
}

function* everyFile(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (SKIP.has(entry.name)) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            yield* everyFile(full);
        } else if (entry.isFile()) {
            yield full;
        }
    }
}

/** Every real story file in the tree, by content rather than by name. */
function storyFilesInTree() {
    const out = [];
    for (const full of everyFile(ROOT)) {
        let head;
        try {
            const fd = fs.openSync(full, 'r');
            try {
                head = Buffer.alloc(12);
                const n = fs.readSync(fd, head, 0, 12, 0);
                head = head.subarray(0, n);
            } finally {
                fs.closeSync(fd);
            }
        } catch {
            continue; // unreadable is not our problem to report here
        }
        const kind = storyKind(head);
        if (!kind) continue;
        const bytes = fs.readFileSync(full);
        out.push({
            rel: path.relative(ROOT, full).split(path.sep).join('/'),
            kind,
            bytes: bytes.length,
            sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
        });
    }
    return out;
}

test('every story file in the tree is a known conformance program', () => {
    const unknown = storyFilesInTree()
        .filter((f) => !Object.hasOwn(known.allowed, f.sha256));

    // The report names paths, sizes and hashes -- never a byte of content.
    // Errors are loud and empty-handed.
    const report = unknown
        .map((f) => `  ${f.rel}  (${f.kind}, ${f.bytes} bytes, sha256 ${f.sha256})`)
        .join('\n');

    assert.equal(
        unknown.length,
        0,
        `story file(s) in the tree that are not on the conformance allowlist:\n${report}\n`
        + 'If this is a commercial game, it does not belong here at all -- delete it and\n'
        + "read it from the player's own installation instead. If it is a new conformance\n"
        + 'program from https://eblong.com/zarf/glulx/ , add its hash to\n'
        + 'test/known-story-files.json with a note saying where it came from.',
    );
});

test('the allowlist still describes files that are actually here', () => {
    // A hash nobody can account for is the stale half of the same problem:
    // it would silently admit a file matching it.
    const present = new Set(storyFilesInTree().map((f) => f.sha256));
    const orphans = Object.entries(known.allowed)
        .filter(([hash]) => !present.has(hash))
        .map(([hash, v]) => `  ${hash} (${v.seen_as.join(', ')})`);
    assert.equal(
        orphans.length,
        0,
        `allowlist entries with no matching file in the tree:\n${orphans.join('\n')}\n`
        + 'Remove them, or fetch the file again. An allowlist nobody checks is a\n'
        + 'standing permission for whatever happens to match it.',
    );
});

test('the allowlist is not empty and every entry looks like a hash', () => {
    const hashes = Object.keys(known.allowed);
    assert.ok(hashes.length > 0, 'known-story-files.json allows nothing');
    for (const h of hashes) {
        assert.match(h, /^[0-9a-f]{64}$/, `not a sha256: ${h}`);
    }
});
