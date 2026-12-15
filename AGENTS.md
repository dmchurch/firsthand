# firsthand

**Play interactive fiction over MCP, firsthand.** The point of the name is the
point of the project: an agent playing a game should discover what a player
would discover, in the order a player would discover it. Not by reading the
walkthrough. Not by opening the game's data files. By playing.

If you are an agent working on this repository, the first section is for you,
and it is not decoration.

---

## Do not spoil the game you are building the tool for

Games with a "deluxe" interface — a map pane, a journal, a recipe list — ship
that data as plain files beside the story. For **Hadean Lands**, the game
this was first built against, four JavaScript files in the install directory
contain **every room, every ritual, every formula and every puzzle answer**,
in readable text. (Knowing the title gives nothing away about its contents;
the files are the hazard, and `test/gitignore.test.js` names it too.)

They are, by the names they ship under: **`recipes.js`, `gamedefs.js`,
`mapdefs.js` and `hooks.js`**. You cannot avoid what you cannot recognise, so
they are named here; `.gitignore` names them too, and a test asserts it.

**Do not open them.** Not to check a format. Not to "just see the shape."

**How long the damage lasts depends on who you are, and it is worth being
precise.** For a human it is permanent. For an agent the obvious reading is
"only this session" — but that is the wrong thing to relax about, because
this is a project whose *point* is an agent playing later. What actually
carries a spoiler forward is **persistence**: a transcript that gets saved, a
memory file, a log entry, a commit message, a comment. Read one of these
files and you are one careless summary away from making it permanent for the
agent who plays next, who may well be you.

**Key names are spoilers too.** Not only prose. An opaque-looking identifier
is the answer to a puzzle written in kebab-case, which is why
`UndiscoveredError` in `src/journal.js` deliberately omits the key it
refused.

**Indirect reads count.** The risk is not only `cat`. A Grep or Glob rooted
above the repository, or a search subagent given a wide scope, can pull file
contents in without anyone deciding to open anything. **Do not search outside
this repository.** The game lives elsewhere on purpose.

This is not a hypothetical caution. It is why `test/fixtures/fake-game-defs.js`
exists: a four-room invented house with a lamp that wants lighting, written to
the same schema, so that every adapter can be built and tested without the real
thing. **If you need to know a shape, the fixture is the answer.**

If the fixture is genuinely wrong or incomplete, prefer documentation. The
remaining route is to delegate the reading to a **separate agent in a context
of its own**, instructed to report *schema only* — never a name, never a
value, and saying what it withheld. **That route needs the repository owner's
explicit go-ahead before you take it, every time.** It is not a loophole in
the rule above; it is a decision someone else makes, and it is how the current
fixture was built.

**Before using that route, check what your own harness does with a delegate's
output.** The whole mitigation is the context boundary, and not every harness
has one. If a sub-process streams its stdout back into your context, or its
transcript is written somewhere your session will later read, then there is no
boundary and you have opened the file yourself by a longer road. Where the
separation isn't real, this route does not exist for you.

The same rule binds the code:

1. **Render only what the game says the player knows.** The host must hold the
   complete entry list to display any of it, so `src/journal.js` refuses
   anything the current game state does not mark as discovered. Asking for an
   undiscovered entry throws, and the error omits the key so that a mistake
   cannot leak through a log. Keep it that way, and keep the tests.
2. **Reimplement the interface's gates; do not bypass them.** A game's own UI
   will refuse to travel to a room the player has not found. A driver that
   skips that check is not more capable, it is cheating.

## Do not vendor game data

Story files and a publisher's UI data belong to their publisher. `firsthand`
ships the code that *finds* them in the player's own installation and reads
them at runtime. It never carries them. `.gitignore` enforces this; do not
weaken it, and `test/gitignore.test.js` checks it both ways.

**But an ignored file is not an absent file.** A real `gamedefs.js` copied
into `fixtures/` can no longer be committed — and still sits in the working
tree, where a plain `grep -r` will happily read it. The same rules would also
hide an adapter file of our own named `hooks.js` with no warning at all. So
the suite additionally fails if any of those four names exists anywhere in
the tree, reporting the path and nothing else.

**Using this with a commercial game means owning that game.**

## Layout

```
src/            layer 1: general. Nothing here knows about any one game.
adapters/       layer 2: per-game. State extraction, travel channel, map.
                NOT YET CREATED. When it is, it belongs at the root beside
                src/, not inside it.
spike/          experiments. Not the public surface, and not stable --
                but `npm run spike` and the manual recipe below both use
                `spike/first-turn.js`, so it is not spare either.
test/           node --test. fixtures/fake-game-defs.js is the invented world.
vendor/quixe    git submodule, upstream erkyrath/quixe.
fixtures/       downloaded story files. Gitignored. See below.
```

The split is the design, not tidiness. Layer 1 should work for any Glulx or
Z-machine game; layer 2 is where one game's peculiarities live. If something
game-specific is creeping into `src/`, that is the signal to widen the adapter
interface instead.

**Two things this file describes that do not exist yet**, said plainly so
nobody goes hunting for them: `adapters/`, above, and the MCP surface itself.
The name says "over MCP" and the tool layer is the next piece of work; today
the working entry points are `src/session.js` and `spike/first-turn.js`. When
the server lands, its transport and the names of its tools and resources
belong in this file, so that a client contract is never something an agent has
to infer from the code.

## Getting set up

```sh
node --version                       # 20 or newer; package.json says so
git submodule update --init          # vendor/quixe
npm test                             # no story file needed
```

The test suite deliberately requires **no game at all** — the fixtures are
hand-written update objects and an invented world. Keep it that way; a suite
that needs a 200 MB install is a suite nobody runs.

For manual experiments, Plotkin's Glulx conformance programs are the right
target, not a novel:

```sh
mkdir -p fixtures
curl -sL https://eblong.com/zarf/glulx/glulxercise.ulx -o fixtures/glulxercise.ulx
node spike/first-turn.js fixtures/glulxercise.ulx "help"
```

`glulxercise` exercises Glk deliberately; `windowtest`, `inputeventtest` and
`autosavetest` cover windows, external events and saves. The full shelf is at
<https://eblong.com/zarf/glulx/>. **Develop against these.** Pointing the
harness at a game you intend to play is how you spoil it one test run at a
time.

## Things that bit us, so they need not bite again

- **One interpreter per process.** The vendored libraries find each other
  through the browser globals `src/shim.js` installs, so a second
  `Session.start()` in the same process would hand back a session sharing a VM
  with the first. It refuses instead, with a message saying why, and a test
  asserts that it fails fast. `node:vm` is the fix if concurrency is ever
  wanted. This went into `shim.js` as a comment when the shim was written, and
  the very next test file opened four sessions and hung for two minutes —
  which is why it is stated here and enforced in code, rather than left
  somewhere a reader has to go and find.
- **`vendor/package.json` declares `"type": "commonjs"` on purpose.** The
  vendored scripts are browser scripts with a `try { exports.X = X } catch {}`
  escape hatch. Under this package's `"type": "module"` that hatch fails
  silently and every library appears not to export. The scope file is the
  documented fix; it is not inside the submodule, so nothing is dirtied.
- **Most of the libraries export a ready instance as well as their class**,
  and `gi_load` accepts them through its options, so sessions can be per-game
  rather than global. **`gi_dispa.js` and `gi_blorb.js` export only the
  class**, so those must be constructed. Prefer passing instances over
  relying on globals.
- **Hand `gi_load` the story as bytes** via its pre-loaded image argument
  rather than letting it fetch a URL. File access stays ours and no
  `XMLHttpRequest` fake is needed.
- **Newer Quixe asks the display layer for libraries by name**, via
  `GlkOte.getlibrary('Dialog')` — *not* through the options it was handed.
  Two ways to lose: omit the method and startup fails inside the VM with a
  confusing stack; return the *unwrapped* Dialog and any interception of
  saves or autosaves is silently bypassed, which fails by doing nothing at
  all.
- **Autosave fires only when the VM resumes from a real input event** — line,
  char, mouse or hyperlink. The opening turn has none, legitimately: going
  back to the start is a restart, not a restore.
- **Content runs usually arrive flattened** as `style, text, style, text` —
  but a run carrying a hyperlink arrives as an object, `{style, text,
  hyperlink}` (`glkapi.js`). Handle both; `src/render.js` does. An update
  carries `windows` only when the window set changes, so a session must
  remember the layout.
- **Spaces go outside emphasis markers**, never inside them. `*word *ends`
  renders as no emphasis at all.

## Commits

Commits here are authored as **Penumbra**, and carry an `Authored-By:`
trailer naming the model that wrote them. That is deliberately *not*
`Co-Authored-By:` — GitHub renders that one as a co-author credit, and there
is no co-author to credit. The trailer is provenance, not attribution: it
records which model's hands were on the keys.

**This section is not attribution guidance and offers none.** It describes the
practice of the repository's primary author, so that a reader of the log is
not puzzled by what they find there. What your own commits should say about
you is not this file's business.

## Style

Plain, boring JavaScript. Comments explain *why*, since the *what* is usually
visible. Tests are `node --test`, no framework.

**Errors are loud, and empty-handed.** A mistake should fail where it happens
rather than quietly becoming an empty string, which in this project is how a
silent failure becomes a spoiler. But the two rules collide the moment
adapters hold real data: one failed `assert.deepEqual` on a definitions
object prints the answers into a test log that may well be committed. So the
general rule is the journal's rule — **say what went wrong, never the keys or
values it went wrong on.** Assert on counts, shapes and membership; never
diff a structure that could be holding a game.

Illustrative — `adapters/` does not exist yet, so `adapter.rooms()` is a shape
to write against and not a function to call:

```js
// No. One failure prints every room, ritual and answer into a log that
// may well get committed.
assert.deepEqual(adapter.rooms(state), expectedRooms);

// Yes. A failure says what is wrong and holds nothing. assert.ok prints
// its message, not the value it was given.
assert.equal(adapter.rooms(state).length, 4);
assert.ok(adapter.rooms(state).includes(startRoom), 'start room not listed');
```
