---
id: '0031'
title: "Build governs: the field, the dead-glob check, and the once-per-context deny"
type: slice
status: accepted
date: 2026-12-10
supersedes: []
superseded_by: []
---

# Slice 0031: Build `governs:` delivery

## Goal

Build ADR-0030: an ADR names the files it governs in a `governs:` glob list, a sibling
script fails the commit when an in-force glob matches nothing, and a `PreToolUse` hook
denies the first edit to a governed file once per context and decision, naming the
decisions to read. This is step 3 of the `[feature]` ledger item "Decisions that arrive at
the point of change"; step 4, the boxel pilot that replays `boxel:ADR-0224`, stays open
there and is the end-to-end test this slice cannot run inside its own repo.

ADR-0030 left two questions for this slice to measure before relying on the answers:
whether the session id survives compaction, and which session id a subagent's hook sees.
Both were measured, and the second changes the design (see Design, "Keying").

## Definition of Done

- **Given** an ADR whose frontmatter carries `governs: [src/a.ts, ../out]`
- **When** the linter runs
- **Then** it fails on `../out` as climbing out of the root, and passes `src/a.ts` without
  opening any source file

- **Given** an `accepted` ADR whose `governs` holds a glob that matches no tracked file
- **When** `check-governs.mjs` runs against that tree, from the pre-commit hook or from CI
- **Then** it exits non-zero naming the ADR and the glob, and the same glob in a
  `superseded` ADR passes

- **Given** a session in which no decision has been delivered, and an in-force ADR
  governing `src/a.ts`
- **When** the model's first `Edit`, `Write` or `NotebookEdit` targets `src/a.ts`
- **Then** the hook denies it with a reason listing that ADR's id, title and file path, and
  the retry of the same edit is allowed

- **Given** that decision was delivered to the main thread of a session
- **When** a subagent in the same session edits `src/a.ts`
- **Then** the subagent is denied once, since it never read the decision

- **Given** a context whose delivered decisions are recorded
- **When** that context is compacted
- **Then** its next edit to a governed file is denied again, and other contexts' records
  are untouched

- **Given** the directory holding the delivered set cannot be written
- **When** an edit targets a governed file
- **Then** the edit is allowed and the operator sees a non-blocking error, so no deny can
  repeat forever

- **Given** decisions whose combined ids, titles and paths exceed 1 KB
- **When** one edit is governed by all of them
- **Then** the reason stays within 1 KB and names the count of the rest and the query that
  lists them

## Design

**Measured first** (2026-12-10, client 2.1.236, `claude-sonnet-5`, logging hooks on
`SessionStart`, `PreToolUse`, `PreCompact`, `SubagentStart` and `SubagentStop` in a
scratch repo):

- *The session id survives compaction.* One headless session kept one id across startup,
  `--resume`, a manual `/compact` and the edit after it. An interactive session kept one id
  across three compactions in its own transcript. Compaction fires `SessionStart` with
  `source: "compact"` and the unchanged id, which is the event that clears a record.
  `--resume` fires `source: "resume"` with the same id; the resumed context still holds what
  was read, so a resume clears nothing.
- *A subagent's hook sees its parent's session id.* Its `PreToolUse` payload carried the
  parent's `session_id` plus `agent_id` and `agent_type`; the main thread's payload has no
  `agent_id`. Keyed by session alone, a subagent would edit governed files without a deny and
  without having read the decision, which is the ADR-0030 incident moved one level down.

**Keying.** The delivered set is keyed by session id and context, where the context is the
`agent_id` when the payload has one and `main` otherwise. This is ADR-0030 decision 6
("once per session and decision") made precise by the measurement it asked for, not a
departure from it: a subagent is a separate context that has read nothing. Compaction
clears only the context that compacted. A parent's compaction leaves a subagent's context,
and so its record, intact; clearing that too would buy an extra deny and no safety.
`source: "clear"` is cleared as well, since a cleared context has read nothing whether or
not the client issues a new id.

**Storage.** One empty marker file per delivered decision, at
`<os.tmpdir()>/stele-governs/<session_id>/<context>/<adr id>`. Markers rather than one
JSON file per session because creating a file is atomic and two parallel edits then cannot
corrupt the set; the worst race is the extra deny ADR-0030 already accepts. Outside the
repo because the record is per machine and per session, and a file under `.claude/` would
need a `.gitignore` entry in every repo running the layer. The session id and agent id
come from the client and become path segments, so each must match `^[A-Za-z0-9-]+$` or the
hook takes the cannot-record path rather than build a path from it. Markers are bytes;
nothing reaps them but the OS's temp cleanup, which is named as the cost.

**Pieces, each in the file that already owns its concern:**

1. `scripts/lint-docs.mjs`: `governs` joins the frontmatter schema as its eighth field,
   amending ADR-0002, and a rule checks its shape from the frontmatter alone (ADR-0030
   decision 1). It is the sixteenth rule, so `CLAUDE.md` §2's count changes with it. Also
   here, the one exported query ADR-0030 decision 5 names: the in-force decisions governing
   a root-relative path, returning only decisions whose file exists.
2. `scripts/check-governs.mjs <tree-ish>`: lists `git ls-tree -r --name-only` and matches
   each in-force glob against it with `path.matchesGlob`. Wired beside
   `check-immutable.mjs` in `.claude/hooks/pre-commit` with the tree it wrote, and in
   `.github/workflows/docs.yml` with `HEAD`. `READ_SCOPE` does not change.
3. `.claude/hooks/pre-edit-governs.mjs`: handles `PreToolUse` (deny or allow) and
   `SessionStart` with `compact` or `clear` (drop the context's record), because both
   halves own one store and splitting them would put its layout in two files. Wired in this
   repo's `.claude/settings.json` only, as the other two lifecycle hooks are; installing the
   layer into consumers is the open `[decision]` ledger item, not this slice.
4. The seed: a function that lists the files changed alongside an ADR in a commit, minus
   `adr/`, `slices/`, generated docs and binaries (ADR-0030 decision 3). `/wrap-up`
   proposes it from the staged files for a new ADR; for backfill it reads the commit that
   added the ADR.
5. `/audit` reports in-force ADRs with no `governs`, and never fails on them.
6. `package.json` `engines` rises to `>=22.20` for `path.matchesGlob`.
7. Backfill in this repo: ADR-0030, and ADR-0018, ADR-0019, ADR-0021 and ADR-0027, which
   govern the hooks and checks this slice touches. Each seeded and then trimmed by hand.

**Existing code considered** (ADR-0013). Reused: `parseFrontmatter` and `loadDocs` for
reading the corpus, so the hook and the check parse frontmatter the way the linter does;
`inReadScope`'s pattern of one exported answer that hooks ask rather than restate;
`post-tool-lint.mjs`'s split of a pure `evaluate()` from stdin and exit codes, which is what
makes the hook testable against fixtures; `check-immutable.mjs` as the model for a script
reading tree names from git, and its two call sites as the wiring. Not reused:
`session-digest.mjs`, though it also handles `SessionStart`, because it injects text and
this clears state, and sharing a file would couple two jobs that ADR-0027 lists separately.
No glob library: `path.matchesGlob` is Node's own (ADR-0025).

## Verification

- `test/governs.test.mjs`: the shape rule (absolute, climbing, braces and commas, non-string
  entries) and the governing-decisions query (in-force only, existing files only, glob
  matching).
- `test/check-governs.test.mjs`: a dead glob fails against a git fixture, the superseded
  exemption holds, an untracked-only match fails, and the pre-commit hook runs it against
  the commit's tree.
- `test/hooks.test.mjs`: deny then allow per decision, a second decision on the same file
  still denied, per-context keying with and without `agent_id`, compaction clearing one
  context only, an unsafe id or unwritable store allowing with an error, and the 1 KB cap at
  and past its boundary.
- `test/read-set.test.mjs` passes unchanged, since `READ_SCOPE` does not move.
- `npm run mutants` gains entries reversing the decisions above: the superseded exemption,
  the per-context key, the retry pass, and the cap (ADR-0028).
- A live probe on the client this ships against, re-measuring ADR-0030's channel claim: a
  deny still reaches the model before the write, and the retry passes. Its result is
  recorded under As built, because a client behaviour is not something a unit test can hold.

## As built

To be written at merge.

Shipped 2026-12-10 on `feat/governs-slice` in four commits: pieces 1 to 3 and 6 together,
then the seed (4), the `/audit` report (5) and the backfill (7) one each. Every Definition
of Done scenario was met, each with a test that names it:

- The climbing glob fails R16 and `src/a.ts` passes without a source file being opened
  (`test/governs.test.mjs`, the shape cases).
- A dead glob in an `accepted` or `amended` record fails `check-governs.mjs`, naming the
  record and the glob, while the same glob in a `superseded` one passes
  (`test/check-governs.test.mjs`). The pre-commit hook was shown to refuse a commit that
  orphans a glob, and CI runs the check on `HEAD`.
- The first governed edit is denied with id, title and path, and the retry is allowed; a
  subagent is denied once on its own key; compaction and `clear` re-arm only the compacted
  context and `resume` re-arms nothing; an unwritable store or an unsafe id allows the edit
  with a non-blocking error; and the reason stays within 1 KB at the boundary and 40 bytes
  past it (`test/hooks.test.mjs`).

**Live probe** (2026-12-10, Claude Code 2.1.236 in the VS Code extension, Node 22.22.3, the
session that built this slice). The first `Edit` to `scripts/seed-governs.mjs` after the backfill was denied before
the write, naming ADR-0030 with its title and path; `git status` showed the file
untouched, and a marker appeared at `<tmpdir>/stele-governs/<session id>/main/0030`. After
the decision was read, the identical edit was retried and passed. The hook entries had been
added to `.claude/settings.json` earlier in the same session and were live without a
restart. One difference from what ADR-0030 expected: the client labels the deny
`PreToolUse:Edit hook error:`, which is the framing that decision rejected exit 2 for. Its
step 1 measurement ran headless (`claude -p`) and saw that framing on exit 2 only, so the
label may differ by client surface. It
did not stop the read here, but the reader was the author with the full design in context,
so this one probe is weak evidence that a cold model would read the decision rather than
treat the hook as broken. The subagent and compaction paths were not probed live, only
unit-tested; the boxel pilot (step 4 of the ledger item) is where a cold reader meets it.

**What shipped beyond or apart from the Design:**

- `check-governs.mjs` filters candidates by each glob's literal directory prefix before
  calling `matchesGlob`, which recompiles its pattern per call: 100 dead globs over 10,000
  names took 4.1 s without the filter and 30 ms with it. The first version of the filter
  dropped live globs like `src//a.ts`, caught by a test written for it.
- The query also has a CLI, `lint-docs.mjs --governing <path>`, because a deny cut at the
  cap names a command the model can run for the rest.
- The seed omits more than the Design listed: `LEDGER.md`, read as one of the records;
  deletions, since a deleted path seeds a dead glob; and names holding glob characters. It
  prints each omission with its reason.
- `/audit` runs `lint-docs.mjs --ungoverned`, a report that always exits 0, rather than a
  lint warning, which would fire for every ungoverned record on every commit. Only an
  absent field is reported: `governs: []` counts as a decision that governs no file, a case
  ADR-0030 does not address.
- Backfill: ADR-0018, ADR-0019 and ADR-0021 are their seeds trimmed to the files each binds,
  dropping `README.md`, `CLAUDE.md` and `package.json`, which describe them without being
  bound. ADR-0027 and ADR-0030 were written by hand, because both were committed before
  their code and their seeds missed the hooks or were empty. That is the blind spot
  ADR-0030 decision 3 names, at its widest: following design-first with the record in its
  own commit leaves the seed nothing to read.
- The hook was written before its tests, against the testing standard. Its tests were
  proven afterwards by mutants instead: `npm run mutants` grew from 25 to 43 non-exempt
  entries across the governs modules, and every one is killed.

**Adversarial pass** (one reviewer, given the diff without this slice). Five findings, all
reproduced or read true. Four were fixed, each with a test that failed first and a mutant
that reverses the fix:

- A record's id became a marker file name unchecked, so `id: ../pwn` in a cloned repo made
  the hook create a file outside the store. Record ids now pass the same segment check as
  session and agent ids, or the edit takes the allow-with-error path.
- `check-governs.mjs` and the seed's backfill listed tree names relative to cwd, so a run
  from a subdirectory found no records and passed a dead glob in silence. Both now read the
  whole tree.
- A root file named `..env` was read as a path climbing out of the repo and never governed.
- `--governing ./src/a.ts` found nothing, and the deny's overflow notice named the command
  with the path unquoted.

The fifth is a flaw in the Design above, which said the worst race is an extra deny. It is
not: because delivery is recorded when the hook denies, a second edit in the same parallel
batch finds the marker and passes before the first deny was read. Fixing it changes
ADR-0030 decision 6, so it shipped as a `[bug]` in `LEDGER.md`, and the code comment that
repeated the Design's claim now names the hole.
