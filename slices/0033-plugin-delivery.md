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

Shipped in one build commit on top of this slice, as designed: the marketplace and plugin
(`.claude-plugin/marketplace.json`, `plugin/.claude-plugin/plugin.json`,
`plugin/hooks/hooks.json`, the 52-line `plugin/hooks/run.mjs`), the three hook scripts added
to the installer's `VENDORED` set, an `opt-in` report from `--apply` and `--update` naming
the two install commands, this repo's `.claude/settings.json` reduced to the plugin
enablement, and the live docs. ADR-0032 gained its `governs:` list; `plugin/**` does not enter
the `.claude-plugin` directory, so the manifest is listed by name.

**Definition of Done, scenario by scenario.**

- *Install.* `test/init-method.test.mjs`: the three scripts arrive byte-identical, an edited
  one is a `--check` problem, no settings file is written, and both `--apply` and `--update`
  print the install commands.
- *Pass-through, missing script, bad name.* `test/plugin.test.mjs`: a deny's JSON on stdout,
  stderr and exit 2 survive the shim unchanged; a missing script exits 1 naming the path and
  `/init-method`; `../hooks/echo`, `echo.mjs`, `''` and `Echo` run nothing; an unset
  `CLAUDE_PROJECT_DIR` throws without blaming the install.
- *Plugin and installer agree.* The same file holds every `hooks.json` name to a vendored
  script, the plugin version to the package version, and the printed install id to the
  marketplace and plugin names.
- *Live, VS Code extension* (client 2.1.236, 2026-12-11; plugin 0.5.0 installed at project
  scope from `Isonimus/stele#feat/plugin-delivery`, session restarted): the ledger digest
  arrived once, as `SessionStart:resume`; the first `Edit` to `plugin/hooks/run.mjs` was
  denied naming ADR-0032, and the retry after reading it passed, with the marker under the
  session's `main` context; a ledger line citing a nonexistent ADR drew one `PostToolUse`
  report, R8 through exit 2, from the cached shim. A headless session the day before showed
  two `SessionStart` hooks, the operator's own and the digest at 2,576 bytes, so nothing
  doubled once the settings wiring was gone. `claude plugin install` left the committed
  `.claude/settings.json` byte-identical, because it was written in the format the install
  produces.

**Deviations.** The branch merged `main` after the 0.5.0 release so the version test could
hold the plugin at the package's version; without it the test failed on 0.4.2 against 0.5.0,
which is the failure it exists to catch. The README's quickstart said `--update` re-syncs;
it is a dry run without `--apply`, measured in a scratch repo, and was corrected here.

**Adversarial pass** (ADR-0017, Sonnet, correctness brief, diff plus `CLAUDE.md` and the
index): no behaviour defect on Linux or macOS. One accepted: the missing-script message used
`join`, so it would show backslashes on Windows; it now names the path with `/`, and no test
on Linux can fail before that fix. One rejected and written at the site: a crashed hook exits
1 rather than denying, because a hook that holds edits on its own failure can hold them
forever (ADR-0030).

**Mutants.** 43 to 45: the shim returning 0 on a missing script, and the shim dropping its
name check. Both killed.

**Carried from the closed ledger item** (the hook layer's build, measured 2026-09-09 on the
same client): a project hook fires beside a user-scope one and displaces nothing; exit-2
stderr reaches the model as a `hook_blocking_error` attachment, and is advisory, since the
write stands and the model chose to comply with a real check and to refuse a demand that
conflicted with the user, which is the in-client reason ADR-0027 keeps invariants out of the
layer; `SessionStart` re-fires on resume with its whole payload, so the digest cap is a cap on
a recurring cost; `PostToolUse` activity is invisible to `--output-format stream-json`, so
tests assert on a hook's own effects. The scripts were built then; this slice delivered them.

**Not measured.** What a teammate's clone offers when the committed settings enable a plugin
that is not installed there, after folder trust; the probe installed by command. It stays in
the ledger.
