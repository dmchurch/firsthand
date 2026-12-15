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
that data as plain files beside the story. For the game this was first built
against, three JavaScript files in the install directory contain **every room,
every ritual, every formula and every puzzle answer**, in readable text.

**Do not open them.** Not to check a format. Not to "just see the shape." One
`cat` ends someone's playthrough permanently, and it cannot be undone by
deciding to forget.

This is not a hypothetical caution. It is why `test/fixtures/fake-game-defs.js`
exists: a four-room invented house with a lamp that wants lighting, written to
the same schema, so that every adapter can be built and tested without the real
thing. **If you need to know a shape, the fixture is the answer.** If the
fixture is wrong or incomplete, fix the fixture — ideally from documentation,
or by delegating the reading to a subagent under instructions to report
*schema only*, never a name or a value. That is how the current one was made.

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
weaken it. **Using this with a commercial game means owning that game.**

## Layout

```
src/            layer 1: general. Nothing here knows about any one game.
adapters/       layer 2: per-game. State extraction, travel channel, map.
spike/          experiments. Deletable. Not part of the public surface.
test/           node --test. fixtures/fake-game-defs.js is the invented world.
vendor/quixe    git submodule, upstream erkyrath/quixe.
fixtures/       downloaded story files. Gitignored. See below.
```

The split is the design, not tidiness. Layer 1 should work for any Glulx or
Z-machine game; layer 2 is where one game's peculiarities live. If something
game-specific is creeping into `src/`, that is the signal to widen the adapter
interface instead.

## Getting set up

```sh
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

- **`vendor/package.json` declares `"type": "commonjs"` on purpose.** The
  vendored scripts are browser scripts with a `try { exports.X = X } catch {}`
  escape hatch. Under this package's `"type": "module"` that hatch fails
  silently and every library appears not to export. The scope file is the
  documented fix; it is not inside the submodule, so nothing is dirtied.
- **The libraries export instances *and* classes**, and `gi_load` accepts them
  through its options, so sessions can be per-game rather than global. Prefer
  passing instances over relying on globals.
- **Hand `gi_load` the story as bytes** via its pre-loaded image argument
  rather than letting it fetch a URL. File access stays ours and no
  `XMLHttpRequest` fake is needed.
- **Newer Quixe asks the display layer for libraries by name**, via
  `GlkOte.getlibrary('Dialog')`. A GlkOte implementation that omits it will
  fail inside VM startup with a confusing stack.
- **Content runs arrive flattened** as `style, text, style, text`, and an
  update carries `windows` only when the window set changes. A session must
  remember the layout.
- **Emphasis markers must sit inside the surrounding spaces.** `*word *ends`
  renders as no emphasis at all.

## Style

Plain, boring JavaScript. Comments explain *why*, since the *what* is usually
visible. Tests are `node --test`, no framework. Errors are loud: a mistake
should fail at the point it happens rather than quietly becoming an empty
string, which in this project is how a silent failure becomes a spoiler.
- **Quixe fetches Dialog through `GlkOte.getlibrary('Dialog')`**, not through
  the options it was handed. A display layer that returns the unwrapped
  Dialog there will silently bypass any interception of saves or autosaves.
- **Autosave fires only when the VM resumes from a real input event** — line,
  char, mouse or hyperlink. The opening turn has none, legitimately: going
  back to the start is a restart, not a restore.
