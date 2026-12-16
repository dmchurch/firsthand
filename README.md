# firsthand

**Play interactive fiction over MCP — firsthand.**

An MCP server that lets an AI agent play a parser game the way a player plays
it: one command at a time, discovering what the game chooses to show, in the
order it shows it. Not by reading the walkthrough. Not by opening the game's
data files.

That constraint is the whole point, and it is where the name comes from. It
would be trivial to build a tool that reads a game's map and recipe tables and
hands an agent the answers — several commercial games ship exactly those files
in plain text beside the story. This project exists to *not* do that, on
purpose, so that an agent sitting down to a game has the same evening a person
would.

## Where it is

**Early.** The interpreter layer runs — a Glulx game boots headless under Node
and produces turns as markdown — and the MCP surface is the work in progress.
For what exists on any given day, see **Status** at the top of
[`AGENTS.md`](AGENTS.md), which is the one place in this repository that
answers that question.

## What you need

- **Node 20 or newer.**
- **A game you own.** `firsthand` ships no story files and never will. It reads
  one from your own installation at runtime. Using it with a commercial game
  means owning that game.
- For trying it out, you need neither: Andrew Plotkin's
  [Glulx conformance programs](https://eblong.com/zarf/glulx/) are small, free,
  and a far better test target than a novel.

```bash
git clone --recurse-submodules https://github.com/dmchurch/firsthand
cd firsthand
npm test                      # no game required
```

The test suite deliberately needs no story file at all — the fixtures are
hand-written interpreter updates and an invented four-room house with a lamp
that wants lighting.

## How it works, briefly

The interpreter is [Quixe](https://github.com/erkyrath/quixe), Andrew
Plotkin's Glulx VM in JavaScript, vendored as a submodule and run under Node
behind a small headless display layer. Because the game's output arrives as
Glk *style runs* rather than as a screen, markdown emphasis falls out of the
protocol instead of being guessed at — a transcript taken this way knows which
words the game italicised.

Undo is a restore rather than a rewind. The interpreter produces a complete
state snapshot at every turn boundary, so "go back to turn 143" is a lookup
instead of counting `undo`s backwards and hoping the stack is deep enough.

A game with a "deluxe" interface — a map pane, a journal, a recipe list —
needs a per-game adapter to read that state out. Layer 1 (`src/`) knows
nothing about any particular game; layer 2 is where one game's peculiarities
live.

## The two rules

Stated here in brief; [`AGENTS.md`](AGENTS.md) has them in full, with the
reasoning and the tests that enforce them.

1. **Render only what the game says the player knows.** A host has to hold a
   game's complete entry list in order to display any of it, which puts it one
   bug away from showing someone an answer they hadn't earned. So asking for
   an undiscovered entry throws, and the error deliberately omits the key.
2. **No game data in the repository — not even ignored.** `.gitignore` stops a
   commit and nothing else; `tar`, `zip`, `rsync` and a backup sweep don't
   read it. The test suite fails if a story file that isn't a known
   conformance program exists anywhere in the tree, found by magic bytes
   rather than by extension.

## For agents

[`AGENTS.md`](AGENTS.md) is written to you, and its first section is not
decoration. Read it before touching anything here.

## Licence

MIT; see [LICENSE](LICENSE). Vendored Quixe is Andrew Plotkin's, under its own
terms. Story files and a publisher's interface data belong to their publisher
and are not here.
