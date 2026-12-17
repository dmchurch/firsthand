# firsthand

**Play interactive fiction over MCP, firsthand.** The point of the name is the
point of the project: an agent playing a game should discover what a human
would discover, in the order a human would discover it. Not by reading the
walkthrough. Not by opening the game's data files. By playing.

*(Deliberately "a human" and not "a player". If you are playing the game you
**are** the player — that word is yours, and the rules below that say "the
player" mean you. The comparison class is a human at the same point in the
same game.)*

If you are an agent working on this repository, the first section is for you,
and it is not decoration.

---

## Start here

Six lines, then *Status*, then the reasons behind them. **Rule 1 is the point
of the whole thing, not a safeguard around it:** this tool exists so an agent
can play a game it has not read, and an agent that reads the game while
building the tool has already spent what the tool was for.

1. **Do not open the game's own data files** — `recipes.js`, `gamedefs.js`,
   `mapdefs.js`, `hooks.js`. Not to check a format.
2. **Do not raise a search root above this repository**, and do not hand a
   subagent a wider one.
3. **Need a shape? Use `test/fixtures/fake-game-defs.js`,** the invented world.
   Never the real install.
4. **Keep game-specific behaviour out of `src/`.** That is what layer 2 is for.
5. **`git submodule update --init`, then `npm test`.** No game required, ever.
6. **If you already opened one of those files, say so** — *Do not spoil the
   game you are building the tool for* says how, and it is not a disaster.

## Status, as of 2026-12-16

The one place to look for what exists, and the one place to update.

| | |
| --- | --- |
| **Working** | headless Quixe under Node: `src/session.js`, `src/shim.js`, `src/render.js`, `src/journal.js`, `src/snapshots.js`, `src/worker.js`, `src/game.js`, `src/rpc.js` (JSON-RPC framing and dispatch only — no MCP method is implemented yet), `src/paths.js` (the out-of-tree state root; it computes and refuses, and creates only when asked), `src/runner.js` (supervision: handles, the idle timeout, no I/O), `src/channel.js` (the internal protocol and its version check), `src/runner-main.js` (the runner as a listening process). Spikes: `spike/first-turn.js`, `spike/snapshot-shape.js`, `spike/restore.js`. For the test count, run them |
| **Not written yet** | **the MCP surface** — *The MCP surface, as planned* is a contract and not a report; no MCP method exists. **The runner exists in part:** it supervises games, mints handles, enforces the idle timeout and speaks a versioned internal protocol over a pipe or socket. It does **not** write to disk, hold threads or a snapshot tree, resume a game it has forgotten, or host MCP over HTTP — those parts of *The runner* and *Threads* remain a contract. **`adapters/`**, layer 2, which the Layout below describes and the tree does not contain |
| **Capture and restore** | snapshots. `Session.start` takes `restoreFrom` and `expectSignature`; `Game.undoTo` goes back to a turn by **replacing the worker process**, because a VM is one per process and a restore has to be a fresh one. It reports the turn reached and whether that was exact. **`SnapshotStore`'s retention limit (`keep`, default `Infinity`) stays, but its `#prune()` drops oldest-first by turn number, which is not yet the thread-aware definition of "first" that *Threads* below requires** |
| **Unbuilt, not merely untested** | **persistence of any kind.** The vendored `dialog.js` is the *browser* backend: it keeps saves in `localStorage`, and `src/shim.js` provides that in memory, so an in-game save lives until the process exits and no further. `Dialog.streaming` is false. Filesystem saves would mean `electrofs.js` or a backend of our own, and save interchange with a live Lectrote waits on that |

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

**Indirect reads count**, and the risk is not only `cat`. A search can pull a
file's contents in without anyone deciding to open anything. So, concretely:

- **Do not raise a search root above this repository.** No `grep -r ../`, no
  Glob or Grep whose path argument leaves the tree, no `cd` out and search
  back. The repository root is the boundary.
- **Safe to read freely:** everything tracked here, and `vendor/quixe`, which
  is an interpreter. It does carry one story file,
  `vendor/quixe/stories/glulxercise.ulx` — Plotkin's conformance program, not
  a game anyone plays. Said after looking, because the first version of this
  line claimed the submodule held no story at all.
- **`fixtures/` at the root is where story files land** — *Getting set up*
  tells you to download conformance programs into it — **and conformance
  programs are the only ones allowed there**, or anywhere else in the tree.
  That is enforced now rather than hoped for: see *Nothing a game needs may
  live in the tree*. **`test/fixtures/` is a different directory entirely** —
  the invented world, and no story file in it.
- **A delegate's scope is your scope.** Handing a subagent a wide root, or a
  search tool that defaults to the home directory, is the same act as doing it
  yourself with extra steps.

The game lives elsewhere on purpose. Leave it there.

**If you have already opened one, the useful thing is to say so.** A rule with
no recovery path just teaches concealment, so here is one.

**Stop. Do not summarise or quote what you saw, and do not commit anything
that touches it.** Persistence is what makes a spoiler permanent, so keeping
it out of what gets written down is most of the damage control — **but not
all of it, because the session that read the file is itself a record.** If
your harness can discard that context, that is the stronger remedy, and it is
worth asking for rather than assuming.

*The rest of this paragraph is the primary author's own practice and nothing
the repository's owner has ruled on: then say which file you opened and
roughly how much of it, early, because an unreported spoiler is a worse
outcome for the project than a reported one. Keep that or strike it as suits
whoever you answer to.*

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
them at runtime. It never carries them. **Using this with a commercial game
means owning that game.**

`.gitignore` is the first line and the weakest one — it stops a commit and
nothing else, for the reason set out under *Nothing a game needs may live in
the tree*. Do not weaken it; `test/gitignore.test.js` checks it both ways. The
rules that actually bind are the two tree checks below.

**But an ignored file is not an absent file.** A real `gamedefs.js` copied
into `fixtures/` can no longer be committed — and still sits in the working
tree, where a plain `grep -r` will happily read it. The same rules would also
hide an adapter file of our own named `hooks.js` with no warning at all. So
the suite additionally fails if any of those four names exists anywhere in
the tree, reporting the path and nothing else.

**The same goes for the story file, and `test/no-game-in-tree.test.js`
enforces it.** Detection is by **magic bytes, not extension** — `Glul` for a
bare Glulx image, `FORM`…`IFRS` for a Blorb — because a rule keyed to
`*.gblorb` is beaten by renaming the file to `notes.dat`, which is exactly what
an agent in a hurry does. Exceptions are by **content hash**, listed in
`test/known-story-files.json`, so a commercial game cannot get in under a
borrowed name like `windowtest.ulx`. Plotkin's conformance shelf is allowed
because it has to live here to be useful; anything else that really is a story
file fails, and the failure reports path, size and hash — never a byte of
content. *(Known gap, said plainly: Z-machine files have no magic number, so
only `.gitignore` covers those.)*

## Nothing a game needs may live in the tree

**Playing a particular commercial game must never require adding anything
un-checked-in to this repository** — the owner's rule, and the one that
governs where every writable path goes. Working directories that are designed
to live in-tree, `node_modules/` and the like, are the exception; a story
file, a save, a snapshot, a transcript and a per-game config are not.

**The reason, in the owner's words: *"I don't ever want a blind tar of the
directory to pick up files it shouldn't."*** That is why absence beats
ignoring, and it is worth seeing how completely it generalises. `.gitignore`
is a **git**-specific mechanism, and not one of the ways a directory actually
gets copied consults it: `tar`, `zip`, `rsync`, a backup sweep, `npm pack`, a
Docker `COPY`, a drag onto a USB stick, an agent told to attach the project to
a bug report. **The tree is what gets copied.** An ignore rule protects the
commit and nothing else, so for anything that must not leave this machine,
being ignored is worth approximately nothing.

Today this holds for a reason nobody designed: **nothing here writes to disk
at all.** `Session.transcript()` returns a string, snapshots are held in
memory, and the vendored Dialog is the browser backend, so an in-game save
goes to the shim's in-memory `localStorage`. The `saves/`, `snapshots/`,
`transcripts/`, `*.glkdata`, `*.glksave` and `autosave.*` lines in
`.gitignore` are anticipatory, and under this rule they describe a design we
do not want rather than one we have.

**So when persistence arrives, it arrives with an explicit out-of-tree root.**
Not a default that happens to land in the working directory, which is the
repository root whenever anyone runs `npm` anything. The checkable form is a
test that lists the tree before and after a session that saves, and fails if
one file appeared.

**That root now exists, ahead of anything that writes to it: `src/paths.js`.**
It is the only place that answers *where does state go*, and it **throws** on
an answer inside this package rather than merely discouraging one — forbidden
would not be enough, since *a defect persists wherever a call can succeed while
being wrong*. `FIRSTHAND_STATE` overrides; otherwise `%LOCALAPPDATA%\firsthand`
on Windows and `$XDG_STATE_HOME/firsthand` or `~/.local/state/firsthand`
elsewhere, macOS included and deliberately. **It creates nothing on import** —
computing a path and making a directory are separate calls, so the tests never
touch a real machine's state. **The tree-listing test above is written**, in
`test/paths.test.js`, and it covers whatever writes through these functions
later. Both guards were checked by mutation: breaking the in-package refusal,
and making `ensure()` leave a stray directory, each fail exactly the test that
covers them.

## Layout

```
src/            layer 1: general. Nothing here knows about any one game.
adapters/       layer 2: per-game. State extraction, travel channel, map.
                Whether it exists yet is answered in Status, above, and
                nowhere else. When it is made, it belongs at the root
                beside src/, not inside it.
spike/          experiments. Not the public surface, and not stable --
                but `npm run spike` and the manual recipe below both use
                `spike/first-turn.js`, so it is not spare either.
test/           node --test. fixtures/fake-game-defs.js is the invented world.
vendor/quixe    git submodule, upstream erkyrath/quixe.
fixtures/       Plotkin's conformance programs. Gitignored, AND allowlisted
                by hash -- nothing else that is really a story file may sit
                here, or anywhere else in the tree.
```

The split is the design, not tidiness. Layer 1 should work for any Glulx or
Z-machine game; layer 2 is where one game's peculiarities live. If something
game-specific is creeping into `src/`, that is the signal to widen the adapter
interface instead.

**Status, at the top, is where this file answers what exists; nothing else
here should.** Keeping two answers to that question in one document is how
this section came to describe directories the tree did not have — and
`test/agents-md.test.js` now fails if `adapters/` appears while Status still
calls it unwritten, because a claim nobody can check is the one that rots.
The client contract belongs in this file rather than in the code, and it is
written **before** the code rather than after: *The MCP surface, as planned*
and *The runner*, below. A contract written first can be argued with; one
written afterwards only describes whatever got built.

## The MCP surface, as planned

**No MCP method described here is implemented.** The framing layer underneath
them is; Status, above, is the only place that answers what exists, and this
section should never be read as a second answer. What follows is the contract
being built toward, written down first so that it is a thing to argue with
rather than something inferred from whatever the code turns out to do.

**Transport: hand-rolled JSON-RPC 2.0 over stdio. No SDK.** Pen's lean,
Danielle's agreement on 2026-12-15 — *"I agree with you on hand-rolled. No
need to give ourselves a moving surface."* **Agreed rather than ruled**, so
it is open to being revisited on evidence; what it is not is an oversight.
The reasoning: the wire format is small, stable and specified, the server
does one thing, and an SDK would add a dependency whose releases we would
then be tracking. The cost is ours to pay in framing and error codes, once.
`src/rpc.js` is that layer and knows nothing about MCP or games.

**The target revision is `2026-07-28`, and it is not the protocol you
remember.** Read off the specification on 2026-12-16, because a model's
recollection of this is worth nothing — the revision postdates the training
cutoff of the model that wrote this line, which from memory would have built
the 2025-era shape and been wrong in the first handshake.

- **There is no `initialize` handshake.** That is the *legacy* era, 2025-11-25
  and earlier. A **modern** server is stateless and carries version, identity
  and capabilities as per-request metadata.
- **Every request carries `_meta["io.modelcontextprotocol/protocolVersion"]`**,
  alongside optional `io.modelcontextprotocol/clientInfo` and
  `io.modelcontextprotocol/clientCapabilities`.
- **Servers MUST implement `server/discover`**, answering with
  `supportedVersions`, `capabilities`, and `serverInfo` under the result's own
  `_meta`. On stdio it is also how a dual-era client tells which era we are.
- **A version we do not support is `-32022`**, with `data.supported` and
  `data.requested`, and the client retries. **Not** a fallback to `initialize`.
- **Every result carries `resultType`** — `"complete"`, `"input_required"` for
  the multi-round-trip form, or `"task"` under the tasks extension. **We need
  all three.** An earlier version of this line said the multi-round-trip form
  was not needed; the resume round-trip below *is* that form.
- **One JSON message per line, with no embedded newlines, and no batching.**
  Batching was in the 2025-03-26 revision and is not in this one, so an array
  is not a message; `src/rpc.js` refuses one rather than half-handling it.
- **stdout carries protocol and nothing else.** Logging goes to stderr, which
  the spec allows and tells clients not to read as failure. Exit when stdin
  reaches end-of-file; that is the portable shutdown signal.
- **Cancellation is `notifications/cancelled`**, referencing the request id.

**An error must carry no game content.** `src/rpc.js` turns any throw that is
not a deliberate `RpcError` into `-32603` with a fixed message and no `data`,
dropping the thrown message, because an exception built by interpolating state
is how a room name or a recipe key reaches a client's log. A test asserts the
thrown value does not appear anywhere in the response.

**The tools, and what each is for.** The nouns come from how a player plays,
not from how the interpreter works — and "player" here is whoever is playing,
agent or human, as the note at the top of this file says. **Every tool takes
the game's handle, `game_id`**, which the runner mints and which is **random,
not sequential** (the owner's ruling, 2026-12-16): a guessable handle is a
handle anyone can use. **`start` and `connect` may also need to name a runner**,
and whether they do depends on how handles resolve — see *How a handle
resolves*, below, where one of the three options removes that argument
entirely.

| tool | what it does |
| --- | --- |
| `start` | open a **new** game on a given runner, and get back its handle |
| `connect` | attach to a game **already running**, and get back enough to orient: the turn it is at and the most recent stretch of play, which is the same view `transcript` gives by default. This is how a game someone else started — a human at a terminal client — becomes the agent's to play |
| `wait` | block until there is new text, or until a deadline. Answers the two cases that turned out to be one: a game whose output comes on a Glk timer rather than at a prompt, and a game a human is also typing into. **Backed by the tasks extension** where the client advertises it, so it can run in the background |
| `play` | send a line of input, get the turn back: the text, the turn number, whether a snapshot was kept |
| `go_to` | a targeted move, delivered as an external event rather than typed input, with the gate the UI applies reimplemented here — a client must not be able to walk somewhere the game would not let a player walk |
| `undo_to` | go back to a turn. This is a **restore**, and it replaces the worker process; it answers with the thread and turn reached and whether the turn was exact. Playing on from there may mint a new thread — see *Threads*, below |
| `journal` | the kept notes, as the game's own journal presents them |
| `transcript` | the turns so far, for reading rather than for replay. **Paginated, by line-number range, defaulting to the most recent stretch of play** — the same view `connect` hands back, so arriving at a game and looking back through one are the same act |

**What `wait` has to know about tasks**, read off Claude Code's own MCP
documentation on 2026-12-16 rather than guessed, since that is the client this
is built for:

- **Answer with a task only when the request asks for one** — the extension
  `io.modelcontextprotocol/tasks` under
  `params._meta["io.modelcontextprotocol/clientCapabilities"].extensions`.
  Otherwise the call fails with *Unsupported result type 'task'*.
- **The task reply is the JSON-RPC result** and needs no `content`:
  `resultType: "task"`, `taskId`, `status`, plus `createdAt`, `lastUpdatedAt`
  and `ttlMs`. `status` is one of `working`, `input_required`, `completed`,
  `failed`, `cancelled`.
- **The client then polls `tasks/get`.** Those responses carry
  `resultType: "complete"`, and a `completed` task puts the real tool output in
  the top-level `result.content`.
- **`statusMessage` is not a feed.** It is one current string, replaced by each
  `tasks/get` and **cleared** by a response that omits it. So progressive game
  text cannot stream through it: the text accumulates in the runner, the status
  message carries a short indicator, and the prose arrives on completion.
- **`taskId` must be answerable on a new connection**, because the client asks
  again after a resume. The same requirement as `game_id`, and not a
  coincidence — both are handles into the runner.
- **Unused by this client:** `tasks/result`, `tasks/list` and
  `notifications/tasks`. The outcome has to live in `tasks/get`. A `-32602`
  from us reads as an unknown task, retried for about five minutes.
- `pollIntervalMs` is clamped to 250–30000 and defaults to 2000; a finished
  result should be kept for at least an hour.

**`map` is deliberately later.** It needs `adapters/`, layer 2 — whether that
exists is Status's question and not this section's — and a map built from
`src/` alone would be the game-specific logic leaking into layer 1 that the
Layout section warns about.

## The runner, and why the server is not the thing that holds the game

**The process the client is free to kill must not be the process holding the
game.** That is the whole of it. A modern MCP server is stateless by
construction — the spec says state spanning requests MUST be referenced by an
identifier the client passes each time, that a server SHOULD NOT require the
same process for related operations, and that a client SHOULD NOT use the
stdio process as a lifetime boundary. **A game in progress is the most stateful
thing imaginable.** The two reconcile only if the game lives somewhere else.

So there are two programs, and the split is the owner's, 2026-12-16:

- **The runner** supervises games. One `Game` per game, one worker process per
  `Game`, one interpreter per worker. It owns the history, the snapshots, the
  transcript and the only disk writes. It runs no interpreter itself.
- **The MCP server** is a disposable client of the runner. It holds **no game
  state at all**, and whatever else it holds — a connection, a cache of handles
  — must be losable without consequence. Cycle it per request if you like.

**It is absolutely not the server's job to launch the runner** (the owner's
ruling, and the strong form). If it could, a crashed runner would be silently
replaced by an empty one and the call would *succeed* with the game gone.
With no-launch, *"no runner reachable"* and *"runner has no such game"* are
different errors and a client can say which. Custom codes for those go
**outside** `-32768…-32000`, which the spec reserves.

**Simple mode:** start the runner as a background task, then run the MCP
server as a stdio tool pointed at it. **The runner stays boring** — a plain
foreground process that logs to stderr and exits on a signal — **though see
*Shutdown is not portable*, below, because that last clause is only true on
POSIX**. No service, no
fork-to-daemon, no PID file. Then a terminal, a scheduled task, the desktop
app's background tasks or `nohup` all work and none is required, which matters
more here than usual because this is developed on Windows and there is no
systemd to assume. **The runner MAY host MCP over HTTP itself**, ideally as a
child process, so that front end can die without taking games with it.

**Both front ends are clients of one internal protocol**, and only the runner
touches games. So MCP *semantics* are written once against an abstract channel,
with thin per-transport bindings over them. `src/rpc.js` is the framing for the
internal channel too: the spec's own stdio page says the format works unchanged
over sockets, and `serve({input, output})` takes streams.

**The channel between them is versioned from the start, and matched exactly.**
Two programs shipped together but launched separately *will* drift — the
package gets upgraded while yesterday's runner is still up. For now a mismatch
is refused outright, with both versions named in the error. A negotiating
handshake can come later, for the case where one side is easier to patch than
the other; what cannot come later is the version field.

**Finding the runner is the user's business, and there is no default address.**
A command-line argument when the server is launched that way, or — for a client
that cannot pass one — **a parameter on `start` and `connect`**, which is the
owner's shape and the one that asks least of the server. An anonymous runner is
then a real option, since an unguessable pipe name is a capability.

**The server holds no runner as a matter of record, and may hold one as a
cache.** The line is worth drawing precisely, because an earlier draft here
drew it in the wrong place. A `connect` tool that *pointed the server at a
runner* and relied on it keeping that is the state the spec says MUST be a
client-passed identifier: wrong, and removed. A **cache of handles the server
has already handed out** is a different object — nothing depends on it, every
entry is re-derivable, and losing it costs a reconnection and nothing else.
**The discriminator is whether losing it loses anything but time.**

**How a handle resolves is an implementation choice, and there are three.**
An earlier version of this section called self-routing handles a ruling; they
are the owner's preferred *default*, not a requirement, and the distinction
matters because the other two are simpler where they apply.

1. **Runner given on the command line.** Then the handle is **purely
   runner-defined** — it means nothing outside that runner, and `start` and
   `connect` need no runner parameter at all, because there is only one. The
   simplest deployment, and the one to reach for first.
2. **Self-routing handles**, the owner's default where the platform allows it:
   **the handle is a pipe name**, in a known directory, so resolving it is
   opening it — no registry, nothing to go stale. On Windows that directory is
   the `\\.\pipe\` namespace with a prefix rather than a real directory;
   elsewhere it can be an actual one under the state root.
3. **A cache in the server**, mapping handles it has handed out to runner
   addresses, so a restarted server does not need `connect` again. **This is a
   cache and not a record**, and the test it must keep passing is that losing
   it costs only time: every entry is re-derivable by connecting again. That is
   what keeps it from contradicting *only the runner writes*, which is about
   the state of games and not about a server's own convenience.

A handle is a **capability** under (2) in particular: unguessable, and not
something to write into a log.

**Per-game pipes still terminate at the runner** (the owner's correction,
2026-12-16, against my inference that they would let traffic bypass it). They
are runner endpoints and **largely interchangeable** — any of them will serve
any request — and what a per-game pipe adds is a **default handle**, so a
client talking down that pipe need not name the game each time. So the runner
stays the only thing that touches a game, and *only the runner writes* survives
intact. My version would have made each game process its own writer, which is
more moving parts for no gain I could name when asked.

**Turn numbers are the parent's and never the worker's**, because a worker
renumbers from zero every time it is replaced.

### Shutdown is not portable, so nothing here is guaranteed

**Node does not support `SIGTERM` on Windows.** `src/runner-main.js` installs
`SIGINT` and `SIGTERM` handlers, and on Windows only the first can ever fire —
a `taskkill`, a Task Manager stop, or a closed terminal window runs none of
them. **So "exits on a signal" describes POSIX**, and on the platform this is
developed on the graceful path covers Ctrl-C in an attached console and
nothing else. Found 2026-12-16 by building the runner, not by reading.

**This is load-bearing rather than cosmetic**, because *Persistence* below
treats TTL expiry as the flush point, and a flush that only happens on a
graceful stop is no guarantee where graceful stops are not available. *(That
section said **guaranteed**, flatly, until this was found. It no longer claims
one at all, and this paragraph is why.)*

**Ruled, 2026-12-16: weaken the word, and add nothing.** The owner's words:
*"Agreed on weakening the word. Nothing here needs a guarantee."* **No
mechanism**, because the design already contains its own mitigation — for a
replay-safe game the command log is the durable artifact and is cheap enough
to write often, so losing a final flush costs replay time rather than state.
The word was the only thing wrong.

Two alternatives were weighed and **not** taken, recorded so that nobody
re-proposes them as new. **Exiting on stdin end-of-file**, the portable signal
the MCP section uses for its own process, carries a trap: a detached runner
has stdin on the null device and is therefore already at EOF, so watching it
unconditionally would make a backgrounded runner exit the moment it started.
**A periodic checkpoint** buys a bound on loss by paying in writes, which is
the wrong trade while the thing it protects is re-derivable.

### The trust surface, which the socket defines

**Anything that can reach the runner's address can drive any game it holds.**
Single-user machine, so the stakes are low, and this is written down rather
than left to be discovered. `game/list` makes it concrete: it returns every
handle to any caller that connects. **So a handle is a capability against
guessing and not against access** — 128 random bits stop a handle being
forged, and nothing stops a process that can open the pipe from asking for all
of them. If that ever needs to change, `game/list` is the method to restrict
and the address's own permissions are the real control.

### Persistence, which the runner alone owns

**Best-effort and eventually consistent** (the owner's ruling). A turn only has
to reach memory before it is returned to the agent; getting it to disk is the
runner's business, at whatever moment suits — immediately, the next idle point,
or later. Four things follow:

- **Which artifact recovery leans on depends on the game** — see *Threads*,
  below. For a **replay-safe** game the **command log** is the thing it cannot
  be rebuilt without, and the log is bytes rather than hundreds of kilobytes,
  so it can be written often. For a game that is **not** replay-safe the
  **snapshot is the record**, and nothing cheaper will do.
- **So write both, and let the cheap one be frequent.** A snapshot beside a log
  turns a replay into a load; a log beside a snapshot narrows how much a crash
  can cost. When a snapshot is written it is **the latest *snapshot*, not the
  latest turn** — a turn judged not worth keeping has none — so **the file
  records which turn it holds**, which is what lets a resume say truthfully
  where it landed.
- **The write is atomic** — temp file, then rename. Eventual is fine;
  half-written is not, and a crash mid-write is exactly when it is read.
- **TTL expiry is the flush point, and nothing about it is guaranteed** — a
  graceful stop is not available on every platform (*Shutdown is not
  portable*, above) and **the design does not need one**, since the command
  log is what a replay-safe game is rebuilt from. So the normal path usually ends
  somewhere clean and the best-effort write only has to cover hard crashes.

**A game has a TTL of about ten minutes** with no requests, and then it stops.
This is a connection timeout, not a policy about games: an agent waiting for
something to happen in-game should be **blocking on a live poll**, and a poll
is a request, so it keeps the game alive and the mechanism documents itself.
**This is also what dissolves the "what should a timer do while nobody is
watching" question** — a stopped game is not a paused clock, it is a restore,
which the game already understands.

**Picking a game back up is a round-trip, not a surprise.** When a call arrives
for a game the runner no longer has running, it brings that game back — from
its most recent surviving snapshot where there is one, and otherwise by
replaying its command log — and answers with the multi-round-trip form: *this
game was picked up from where it dropped, this is the turn it is at, please try
again.* The client retries with a different JSON-RPC id, as the spec requires.
**A replay can take a while**, which is the other reason that answer is a
round-trip rather than a silent wait.

### Threads: how a game that has been rewound addresses itself

**Every qualifying snapshot is recorded. That does not mean every one is
kept** (the owner's, 2026-12-16, correcting an earlier line here that said
"and none is dropped" — recording and retention are separate questions and
only the first was ever ruled on). A retention limit stays, with a sharper
definition of what it may take.

**Why pruning is safe at all: interactive fiction is unusually reproducible.**
For the great majority of games every command's result is deterministic, so **a
game state can be faithfully recorded as a sequence of commands** — snapshots
are fast access to a state, not the only route to one, and a state can be
rebuilt from nothing but its command list. So for those games a pruned snapshot
costs **time**, not reachability.

**For the minority that are not re-derivable, the snapshot is the record and
not a cache**, and there pruning loses a state outright. *(An earlier version of
this section argued exactly that and gave it as the reason no snapshot may ever
be dropped. The argument was not wrong, it was **unscoped** — true for the games
where it matters and stated as though universal, which would have bought
unbounded growth for every game to protect a few. Keeping the scope is the
whole correction.)*

**So it is *automatic* retention that is conditional on replay-safety.** Where a
game is deterministic, the dials below turn by themselves. Where it is not,
**the runner does not prune unasked**, because what it would be trading away is
not time but the state itself; a runner that cannot tell which kind of game it
has assumes the unsafe one.

**The decision is the client's, and that is the real point — not whether a
player is human.** The runner never originates it. Asked to drop a state it
cannot rebuild, the runner **says what is being given up** and then does it;
what it will not do is decide on its own that the disk matters more than the
state. Nobody has to fill a disk to satisfy a guarantee, and nothing here gets
to make that trade on a client's behalf. This is the same division as
everywhere else in the design: the runner is mechanism, and policy arrives from
outside it.

**"Oldest-after-first" works once "first" is defined properly.** First means
**the state before this thread's first non-shared command** — the state it
diverged *from*. Then pruning may remove any snapshot except one that starts a
thread, and the consequence is the good one: **past a certain point a game's
snapshot tree stops growing with the number of turns and grows with the number
of alternative decisions the player has made.** A long, linear playthrough
levels off; a session that keeps going back to try things pays for exactly
that.

**And the choice points are prunable too, on a second dial**, since in a
replay-safe game a state is reproducible from nothing. So: one limit on how
many ordinary snapshots to keep along a thread, and a separate one on how many
thread-starting snapshots to keep. Losing the latter costs a longer replay and
nothing more — in a replay-safe game, which is the only kind either dial turns
by itself.

**One property gates three rules, and it is better held as one thing than as
three.** *Is this game replay-safe?* — deterministic, no Glk timer, no unseeded
random. On that single answer hang: whether a thread id may be **reused** after
an identical replay; whether a state is **re-derivable** from its command log;
and whether a snapshot may be **pruned without being asked**. The confounders are the same
list every time, so the check belongs to the game and not to any of the three.

**Where a game is replay-safe, the command log is the durable artifact and
snapshots are a cache.** The list of inputs — typed lines and external events
both, since `go_to` is an event — is what such a game cannot be rebuilt
without, and it is bytes rather than hundreds of kilobytes, so crash recovery
can afford to write it often. **Where a game is not replay-safe the snapshot is
the record**, and then there is nothing cheaper to write and nothing safe to
drop. The architecture is the same either way; what changes is which artifact
is load-bearing.

**A turn is addressed by a thread and a number.** The **thread id is
non-numeric and random**; the **turn number is monotonic and continuous**,
incrementing by one. Keeping them as two fields is the whole point — one number
cannot be both an identity and a position without being bad at both.

**A thread id is not a `game_id`**, though both are random and non-numeric. The
`game_id` names a game to the runner, from outside; a thread names one history
*within* that game. One game has many threads and exactly one of them live.

**A thread is a path, not a diff.** Restoring to an earlier turn and then
diverging mints a new thread id, and **every earlier turn exists under the new
thread too**: thread B branching from A at 249 has its own 0–249, the same
states, and its own 250 onward. Two consequences, and the second is why this
shape was chosen over per-snapshot parent pointers:

- **Within a thread, numbering is complete and monotonic**, so "the nearest
  stored snapshot at or before turn N" stays an ordinary numeric lookup.
- **The parent pointer belongs to the thread**, which records the thread it
  came from and the turn it diverged at. Walking between threads is then a
  short chain, and no individual snapshot has to know its ancestry. This is
  git's model.

**Two structures, and they do not advance together.** (a) the tree of stored
snapshots, and (b) the live state. At the end of a stored turn they agree. A
turn judged not worth keeping advances (b) alone, and so does a timer event —
**so two consecutive snapshots are not two consecutive turns.** The game's own
turn counter keeps running through a long walk that stores nothing. Restoring
returns to an earlier part of (a) without (b) advancing; (b) moves forward
again when the timeline diverges onto a new thread.

**What counts as divergence: err on the side of caution** (the owner's rule).
A thread id is reused only when **a restore is followed by the same command and
the resulting state matches**. Anything else is a new thread. A false reuse
silently merges two histories, which is unrecoverable; a false divergence costs
a thread id, which costs nothing.

**The state comparison is "every field but `glk`",** and it is cheap. Measured
on 2026-12-16 with `spike/snapshot-shape.js`: a snapshot is `ram`
(22,272 numbers), `endmem`, `pc`, `stack` (500), `stringtable`, `iosysmode`,
`iosysrock`, `protectstart`, `protectend`, `accel_params`, `accel_funcnum_map`,
and `glk`. Everything but `glk` is interpreter state; **`glk` holds the
windows, streams and GlkOte state, which is the display and must not be
compared** — two arrivals at the same game state have different scrollbacks.
RAM alone is necessary and not sufficient: identical `ram` at a different `pc`
is a different state. *(Known limit: `glk.filerefs` and `glk.streams` could in
principle carry game-relevant state, such as a file the game has open. Both are
empty in the measured case; revisit if that ever stops being true.)*

**The fallback, which does not apply and is kept for the day it might:** where
state cannot be compared, divergence would have to be assumed unless the
command matched *and* the game used no confounding feature — a Glk timer, an
unseeded random. That branch is dead as long as snapshots are comparable.

**Delta compression is a good fit and no longer urgent.** `ram` is the bulk of a
snapshot and barely changes between turns, and the thread's parent edge is
exactly the edge a delta would be stored along — but with growth tracking
*decisions* rather than turns, and pruning allowed down to the choice points,
the pressure that would have made it necessary is gone. Measured sizes, for
whoever revisits this: JSON is about **2.7× the game's RAM**, one `ram` entry
per byte — `glulxercise`, 17,664 bytes of RAM, gives 47,011 chars;
`autosavetest`, 22,272, gives 61,089. The conformance shelf runs up to
`Advent`'s 51,200 bytes, so about 138 KB a snapshot. **No figure is recorded
for a large commercial game**, and the expectation of a few hundred KB to low
megabytes of RAM is an expectation and not a measurement.

*(`transcript`'s pagination was settled the same day — by line-number range,
defaulting to the most recent play — and so was whether per-game pipes bypass
the runner. They do not.)*

## Getting set up

Either shell; these three are the same in both.

```bash
node --version                       # 20 or newer; package.json says so
git submodule update --init          # vendor/quixe
npm test                             # no story file needed
```

The test suite deliberately requires **no game at all** — the fixtures are
hand-written update objects and an invented world. Keep it that way; a suite
that needs a commercial game installed is a suite nobody runs.

For manual experiments, Plotkin's Glulx conformance programs are the right
target, not a novel. **The submodule already carries one** —
`vendor/quixe/stories/glulxercise.ulx`, byte-identical to the download below —
so the quickest run needs no network at all:

```bash
node spike/first-turn.js vendor/quixe/stories/glulxercise.ulx "help"
```

For the rest of the shelf:

```bash
mkdir -p fixtures
curl -sL https://eblong.com/zarf/glulx/glulxercise.ulx -o fixtures/glulxercise.ulx
node spike/first-turn.js fixtures/glulxercise.ulx "help"
```

```powershell
New-Item -ItemType Directory -Force fixtures
Invoke-WebRequest https://eblong.com/zarf/glulx/glulxercise.ulx -OutFile fixtures/glulxercise.ulx
node spike/first-turn.js fixtures/glulxercise.ulx "help"
```

This is developed on Windows. **Both forms were run before being written here**,
and each produced a file whose SHA-256 matches the vendored copy
(`b732127f…`), which is also how the byte-identical claim above was settled.

**A newly downloaded conformance program will fail `npm test` until you add
its hash** to `test/known-story-files.json`. That is deliberate, not a snag:
the test cannot tell Plotkin's work from a commercial game by looking at it,
so someone decides, once, per file, and writes down where it came from. The
failure message says so too.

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
  somewhere a reader has to go and find. **Two test files can each start a
  session only because `node --test` runs each file in its own process**; put
  them in one file and the second start is refused. And **restoring a snapshot
  needs a fresh interpreter, so it needs a fresh process** — which is why the
  **runner's** design is a worker process per game rather than a loop. (It said
  "the MCP server's design" until 2026-12-16, when the server stopped being the
  thing that holds a game at all.)
- **A Blorb-wrapped story needs `Blorb` in `load_run`'s options.** Without it,
  loading dies with *"no BlorbClass is available"* — `gi_load` builds a reader
  only from its options or a `window.BlorbClass`. `gi_blorb.js` exports only
  the class, and **it lives under `glkote/`, not `quixe/`**, the same
  counterintuitive split that hides `gi_load.js` under `quixe/`. A bare `.ulx`
  never needs any of this, which is why only the conformance shelf caught it;
  `test/blorb.test.js` now covers it.
- **A timer-driven game hangs `Session.turn()` for ever, today.** Glk games can
  ask for timer events — `glkapi.js` has `evtype_Timer` and
  `glk_request_timer_events`, and an update carries `timer: <interval>` out to
  the display layer. **`CaptureGlkOte.update()` ignores `arg.timer`**, and
  `#settle()` resolves a turn only when the VM asks for *input*. So a game that
  prints on a timer without asking for anything never settles, which is the
  same shape as the four-sessions hang this list already records. Found
  2026-12-16 by reading the vendored source after the owner asked for a
  wait-for-new-text tool; the fix belongs with `wait`, in the runner.
- **The MCP revision in your head is probably the wrong one.** On 2026-12-16
  the planned surface was written from a model's recollection and said
  `initialize`; the live specification's current revision, `2026-07-28`, has no
  handshake at all and is a different protocol era. The cost of checking was
  four page reads. **Treat every protocol fact here as needing a source**, and
  if the revision has moved again, this section is what went stale.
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
- **After a restore, the first "turn" is a redraw, not a turn.** The
  interpreter replays the restored window buffer, so that turn's markdown is
  the whole scrollback up to the snapshot — banner included. Appending it to a
  transcript duplicates everything before the restore point. This also makes
  "did the restore take?" harder to test than it looks: the banner's presence
  proves nothing, and the discriminator has to be output the snapshot's own
  history produced. `spike/restore.js` has the demonstration, including the
  first version of the check, which was wrong.
- **Content runs usually arrive flattened** as `style, text, style, text` —
  but a run carrying a hyperlink arrives as an object, `{style, text,
  hyperlink}` (`glkapi.js`). Handle both; `src/render.js` does. An update
  carries `windows` only when the window set changes, so a session must
  remember the layout.
- **Spaces go outside emphasis markers**, never inside them. `*word *ends`
  renders as no emphasis at all.

## Commits

Commits here are authored as **Penumbra**, apart from the repository owner's
own, and carry an `Authored-By:` trailer naming the model that wrote them. That is deliberately *not*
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

Illustrative: `adapter.rooms()` is a shape to write against, not a function to
call. Whether layer 2 exists is Status's question, not this section's.

```js
// No. One failure prints every room, ritual and answer into a log that
// may well get committed.
assert.deepEqual(adapter.rooms(state), expectedRooms);

// Yes. A failure says what is wrong and holds nothing. assert.ok prints
// its message, not the value it was given.
assert.equal(adapter.rooms(state).length, 4);
assert.ok(adapter.rooms(state).includes(startRoom), 'start room not listed');
```
