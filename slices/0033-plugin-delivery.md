---
id: '0033'
title: "Build the plugin that delivers the hook layer, and vendor the scripts it runs"
type: slice
status: accepted
date: 2026-12-10
supersedes: []
superseded_by: []
---

# Slice 0033: Deliver the hook layer as a plugin

## Goal

Build ADR-0032: a Claude Code plugin in this repo carries the lifecycle layer's wiring and a
shim, `/init-method` vendors the hook scripts the shim runs and reports how to opt in, and
this repo drops its own `.claude/settings.json` wiring to run the plugin like any consumer.
This closes the delivery half of the ledger's hook-layer `[feature]` and unblocks the boxel
pilot of `governs:` (step 4 of its item) and the guided `/init-method` walkthrough.

## Definition of Done

- **Given** a repo with no install
- **When** `/init-method --apply` runs
- **Then** `.claude/hooks/` holds `post-tool-lint.mjs`, `pre-edit-governs.mjs` and
  `session-digest.mjs` byte-identical to the toolkit, `--check` calls an edited one a
  problem, no `.claude/settings.json` is written, and the output names the two commands that
  install the plugin

- **Given** the plugin's hook fires in a repo holding the named vendored script
- **When** the shim runs it
- **Then** the script receives the hook's stdin unchanged, and its stdout, stderr and exit
  code reach the client unchanged, so a deny is still a deny and exit 2 is still exit 2

- **Given** the plugin's hook fires in a repo without the named script
- **When** the shim runs
- **Then** it exits 1 with a line naming the missing path and `/init-method`, never 0

- **Given** a name that is not a plain hook name, such as `../../x`
- **When** the shim is invoked with it
- **Then** it exits 1 without running anything

- **Given** the plugin's `hooks/hooks.json`
- **When** the test suite runs
- **Then** every entry invokes the shim with a name whose script is in the installer's
  vendored set, and the plugin's version equals `package.json`'s, so a release cannot ship a
  plugin naming a script consumers never receive or a version string that pins the old copy

- **Given** this repo after the slice
- **When** a session starts in it with the plugin installed at project scope, in the VS Code
  extension
- **Then** the digest is injected once, the first edit to a governed file is denied and the
  retry passes, and nothing fires twice

## Design

**Layout** (ADR-0032 decision 1). `.claude-plugin/marketplace.json` at the root lists one
plugin, `stele`, sourced from `./plugin`. `plugin/.claude-plugin/plugin.json`,
`plugin/hooks/hooks.json` and `plugin/hooks/run.mjs` are the whole plugin. Consumers add the
marketplace from GitHub (`claude plugin marketplace add Isonimus/stele`) and install
`stele@stele` at project scope. Neither directory joins `package.json` `files`: the plugin
travels by git, and the npm tarball carries only what `/init-method` copies.

**The shim** (`plugin/hooks/run.mjs`). Takes one argument, the hook name, and refuses
anything not matching a plain lowercase name, because the name becomes a path. Resolves
`$CLAUDE_PROJECT_DIR/.claude/hooks/<name>.mjs`; when it is absent, writes one line naming the
path and `/init-method` to stderr and exits 1, a non-blocking error (ADR-0032 decision 2).
Otherwise it runs the script with `process.execPath`, inheriting stdio, and exits with its
status. `CLAUDE_PROJECT_DIR` unset is a broken contract, not an absent install, and throws.

**Vendoring** (ADR-0032 decision 2). The three scripts join `VENDORED` in
`scripts/init-method.mjs`. They import `../../scripts/lint-docs.mjs`, which is already
vendored at that relative path, so they run unmodified in a consumer. The vendored-citation
guard already reads the installer's list, so their `stele:` citations are checked without a
change to the test.

**Opt-in report** (ADR-0032 decision 4). `--apply` and `--update` end with a note giving the
two install commands; nothing runs them and nothing writes `.claude/settings.json`.

**This repo's wiring.** Its `.claude/settings.json` hooks are deleted, and the file keeps
whatever `claude plugin install --scope project` writes, which is the marketplace's GitHub
source and no absolute path. Working on the plugin itself uses `claude --plugin-dir ./plugin`,
which replaces the installed copy for one session. Until this branch merges, the GitHub
marketplace has no plugin on `main`, so the live check installs from this branch's ref.

**Live docs.** The README gains a section on the lifecycle layer, which it has never
documented; CLAUDE.md §2 stops saying this repo wires itself through `.claude/settings.json`;
`docs/releasing.md` step 3 bumps `plugin/.claude-plugin/plugin.json` with `package.json`,
which the version test enforces.

**Mutants** (ADR-0028): the shim exiting 0 on a missing script, and the shim dropping its
name check. Both reverse a decision ADR-0032 makes.

**Governs.** ADR-0032 gains `governs:` once its files exist: `plugin/**`,
`.claude-plugin/marketplace.json` and the plugin test.

## Verification

- `test/plugin.test.mjs`: the shim passes stdin, stdout, stderr and the exit code through
  (a deny's JSON and an exit 2 both survive), exits 1 naming `/init-method` on a missing
  script, refuses a non-plain name without running anything, and throws with
  `CLAUDE_PROJECT_DIR` unset; every `hooks.json` entry names a script in the installer's
  vendored set; the plugin's version equals the package's.
- `test/init-method.test.mjs`: `--apply` vendors the three scripts, `--check` calls an edited
  one a problem, no `.claude/settings.json` is written, and the output names the install
  commands.
- `test/vendored-citations.test.mjs` passes unchanged and now covers the three scripts.
- `npm run mutants` gains the two shim entries above.
- A live probe in the VS Code extension with the plugin installed from this branch, recorded
  under As built: digest once, deny then retry on a governed file, no double firing.

## As built
