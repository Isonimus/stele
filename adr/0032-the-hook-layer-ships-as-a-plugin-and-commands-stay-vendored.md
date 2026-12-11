---
id: '0032'
title: "The hook layer's wiring ships as a Claude Code plugin; its scripts, the commands and the linter stay vendored"
type: architecture
status: accepted
date: 2026-12-10
supersedes: []
superseded_by: []
governs:
  - .claude-plugin/marketplace.json
  - plugin/.claude-plugin/plugin.json
  - plugin/**
  - scripts/init-method.mjs
  - test/plugin.test.mjs
---

# ADR-0032: The hook wiring is a plugin; everything it runs stays vendored

## Context

ADR-0027 fixed what the Claude Code lifecycle layer may do and left open how it reaches a
consumer repo. Decision 4 there described one answer, a vendored `.claude/settings.json`
merged into the repo's own by `/init-method`, and `LEDGER.md` recorded that choice on
2026-09-10 as provisional, because a Claude Code plugin is the platform's own mechanism and
ADR-0025 makes the established solution the default. A departure from it needs a named cost
and a measured build. Neither existed: the merge installer was never built, and no plugin had
been tried. Until this was settled the installer half of the hook layer, the guided
`/init-method` walkthrough and any consumer use of ADR-0030's `governs:` delivery all waited.

**Measured 2026-12-10** (client 2.1.236, `claude -p --plugin-dir`, a scratch repo installed by
`/init-method` holding one ADR that governs one file, seven sessions; the install flow ran
under an isolated `CLAUDE_CONFIG_DIR` so no operator state was touched):

- **The build is 41 lines**: a marketplace manifest, a plugin manifest, a `hooks/hooks.json`
  declaring the same four entries as this repo's `.claude/settings.json`, and a 20-line shim.
- **The shim is forced, not chosen.** `post-tool-lint.mjs` and `pre-edit-governs.mjs` import
  `../../scripts/lint-docs.mjs` relative to their own location. Moved into a plugin they would
  either fail to load or have to carry a copy of the linter, and a copy is a second linter: the
  plugin's version grading edits while the repo's vendored version grades commits. ADR-0027's
  "one checker, one rule list" forbids exactly that. The shim therefore runs
  `$CLAUDE_PROJECT_DIR/.claude/hooks/<name>.mjs`, the repo's own vendored script, passing stdin
  and the exit code through; `CLAUDE_PROJECT_DIR` is set for plugin hooks.
- **Through the shim every behaviour held.** The `SessionStart` digest fired once per session.
  The `governs:` deny blocked the first edit to the governed file, the model read the ADR, and
  the retry passed, with the delivery marker written as ADR-0030 describes. The `PostToolUse`
  lint fired once per edit.
- **Commands do not survive the move as commands.** A plugin `commands/wrap-up.md` answers only
  to `/stele:wrap-up`; with no repo copy a bare `/wrap-up` is `Unknown command`. This repo's
  README, `CLAUDE.md`, docs, templates and commands name the commands bare 35 times.
- **As plugin skills they would.** A plugin `skills/wrap-up/SKILL.md` answers to the bare
  `/wrap-up`, and a repo's own `.claude/commands/wrap-up.md` still takes precedence over it, so
  the adaptation ADR-0023 grants survives. The documentation says a skill beats a command of the
  same name; measured, a repo command beats a plugin skill.
- **Install is a step per clone.** A committed `enabledPlugins` and `extraKnownMarketplaces`
  installed nothing in a headless session. The clone needed `claude plugin marketplace add` and
  `claude plugin install --scope project`, and that install rewrote the committed
  `.claude/settings.json` into its own formatting. The interactive path, where trusting the
  folder may prompt for the install, was not measured.

## Decision

**1. The hook wiring ships as a Claude Code plugin; the hook scripts do not.** The plugin holds
the manifests, `hooks/hooks.json` and the shim, and nothing that judges anything. This repo is
its own marketplace (`.claude-plugin/marketplace.json` at the root), so the plugin is versioned
by the same tags as the package and needs no second repository. This replaces the merged
`.claude/settings.json` of ADR-0027 decision 4: the platform's mechanism is the default
(ADR-0025), it costs 41 lines where the merge installer was never built, and it ends the
contention over a file the repo may already own, which was ADR-0008's problem moved to a JSON
key. Hooks from a plugin run beside the repo's and the operator's own, so there is still no
slot to win.

**2. The hook scripts are vendored like the rest of the machinery.** `/init-method` copies
`.claude/hooks/*.mjs` into the target with the linter they import, so a script and the linter
it calls always come from the same release and `--check` reconciles them byte for byte
(ADR-0006, ADR-0023 decision 2). The shim's whole contract with a repo is a script name: when
the script is absent, which is a repo that never installed the method or is behind the plugin,
the shim says so on stderr naming `/init-method` and exits 1, a non-blocking error. It never
exits 0 over a missing script, which would turn the layer off in silence.

**3. Commands stay vendored, and are not shipped as plugin skills.** Skills would keep bare
names and keep adaptation, and still lose two things this repo decided it needs. `--check`
reads the repo, not the operator's plugin cache, so a stale skill is invisible to it again,
which is the defect ADR-0023 decision 5 exists to stop. And a skill that runs
`seed-governs.mjs --staged` would update through `claude plugin update` while the script it
calls updates through `--update`; two channels for two halves of one behaviour is version skew
by construction. Commands keep their single channel, their classification, and their place in
the repo tree.

**4. Opting in is installing the plugin, and `/init-method` writes no settings.** ADR-0027
decision 5 made the layer opt-in, and a per-clone install is that opt-in. The install command
records the plugin in `.claude/settings.json` itself, which was measured, so the installer
never parses or merges that file. `/init-method` reports the two commands to run; it does not
run them, because they change the operator's machine-level plugin state, which is not a repo
install's to change.

**Rejected, so the next fresh reader need not re-raise them (ADR-0012):**

- **The plugin carries the hook scripts and the linter.** Two linters, for the reason above.
- **Commands as plugin `commands/`.** Every bare reference stops resolving.
- **Commands as plugin skills.** Decision 3.
- **The merged `.claude/settings.json`.** It is the more expensive way to obtain the same hook
  entries, its reconciliation is weaker than a hash (ADR-0027, Consequences), and it competes
  for a file the platform now writes on install.

## Consequences

- ADR-0027 decision 4 no longer describes how the layer is delivered. It is amended to point
  here rather than superseded: its boundary, decisions 1, 2, 3 and 5, is unchanged, and
  decision 4 was not wrong so much as made moot by a vehicle that needs no merge.
- A teammate gets the layer only by running the install in their clone, and the committed
  settings show a formatting diff after it. That is the price of the platform's mechanism, and
  it is paid once per clone.
- The plugin and the vendored scripts can still be out of step, in one direction only: a plugin
  newer than the repo's install may name a script the repo lacks. Decision 2 makes that loud,
  and `--update` is the remedy.
- This repo's own `.claude/settings.json` wiring is redundant once the plugin exists, and
  running both fires every hook twice; the build decides which this repo keeps.
- Measured headless only. Whether a plugin's hooks fire in the VS Code extension and what the
  folder-trust prompt offers are unmeasured, and the build verifies both live before claiming
  them, as slice 0031 did for the deny.
- No `governs:` yet: the plugin's files do not exist, and a glob matching nothing fails
  `check-governs`. The build adds the list, and until then `/audit` reports this record as
  ungoverned, which is accurate.
