# Ledger

The single mutable file in this repo (ADR-0010). Everything else is immutable or
generated. Open work, deferrals, and known defects all live here — there is no second
tracking file, because two files require manual sync and manual sync does not happen.

**Closing an item means deleting its line here.** Do not annotate the source ADR; the
ADR's claim ("at the time of this decision we deferred X") stays true forever and needs
no update. Single writer, one direction.

Format: `- [type] description (ADR-NNNN)` — type is `bug` | `feature` | `deferred` |
`audit`. Cite the source ADR where one exists; rule 8 checks that the citation resolves.

## Open

- [feature] R11 only recognises `scripts/*-verify.(mjs|mts)` wired in `package.json`, so a
  non-Node repo's verify scripts are never checked. Found installing into logos (Python,
  2026-11-18): a `*-verify.py` there would rot unwired, the exact failure R11 exists to stop
  (ADR-0004).

- [decision] The generated decision index (`adr/INDEX.md`) conflicts structurally in
  multi-developer repos: every branch adding a record writes the same count line and the same
  table tail, the resolution is always mechanical (`npm run index`), and GitLab's merge does
  not run custom drivers. bida-ia:ADR-0691 untracks it, builds it on demand locally and as a
  CI artifact, and keeps `--check` for repos that still version it. bida-ia:!197 adds
  post-commit, post-checkout, post-merge and post-rewrite hooks through `.pre-commit-config.yaml`
  so the local index follows the checked-out corpus without manual `npm run index`;
  `default_stages: [pre-commit]` keeps the existing hooks from firing on checkout, and a
  failure in the post-operation hooks only reports. Decide whether to adopt this as the
  method's default for team repos (untracked index plus rebuild hooks), leaving
  tracked-with-check as the solo-dev default, or to untrack everywhere. The script and the
  hook config already support both paths; `/init-method` would generate the config when the
  repo opts for untracked mode. ADR-0036 makes the untracked index an opt-out the hook and
  `--check` honour, declared by ignoring it; what stays open is the default for team repos and
  whether `/init-method` installs the rebuild hooks.

- [deferred] Rule 9 (bare `ADR NNNN` prose references) ships as a warning, not an error —
  567 legacy references exist in boxel. Revisit promoting it to an error once that corpus
  is migrated and the true failure rate is known (ADR-0003). The cross-repo obstacle is
  gone: a bare reference now means unambiguously "in this repo" (ADR-0009), so what
  remains is boxel's legacy volume alone.
- [deferred] Three bare cross-repo citations still warn under R9 — `ADR 0122` in ADR-0003,
  `ADR 0121` and `ADR 0101` in ADR-0004 — and all three name boxel's corpus, so ADR-0009
  requires `boxel:ADR-NNNN`. They sit in immutable bodies, so the source line cannot be
  corrected (ADR-0019). Decided 2026-09-09: the correction is an **inline marker on the line
  following the claim**, machine-read, so the warning clears rather than persisting as a
  floor that hides a genuine fourth. That needs R9 to parse the marker and suppress the
  corrected id for that document, plus fixtures and a mutant. Until it ships the floor is 3,
  and `/audit` cannot tell a new warning from a standing one (ADR-0009, ADR-0019).
- [deferred] What a teammate's clone shows when its committed `.claude/settings.json`
  enables the stele plugin but the clone has not installed it, after trusting the folder:
  the docs describe an "isn't installed here" state and no install prompt, and slice 0033
  installed by command, so it was never seen. Measure it in a fresh clone and say in the
  README what the teammate does (ADR-0032).
- [feature] Decisions that arrive at the point of change: a `governs:` frontmatter field of
  path globs, a generated reverse index (path to the in-force decisions governing it), and a
  lifecycle hook that injects their ids and titles when the agent is about to edit a governed
  file. Today the linter guarantees the records are well formed, and nothing connects a
  decision to the code it governs, so obeying one depends on having read it: enforcement by
  memory, one level above where this repo already removed it (ADR-0003). Chosen 2026-11-09
  over a database (git already is one, and the immutability check and the commit-based hook
  depend on it, ADR-0018, ADR-0019) and over vector search (the largest router measured,
  boxel's `INDEX.md`, is 27 KB across 320 documents and fits in context whole, while top-k
  retrieval misses silently and ranks a superseded decision as readily as its successor).
  **Incident, verified (corrected 2026-11-09):** boxel `75d7ca9` (2026-08-02) wrote into
  `src/sky/Sky.ts` that "the view distance and the dimension are fixed for the page's life",
  true that day. `boxel:ADR-0224` (2026-08-05) made render distance a live setting, which
  falsified it. `2d2fbbc` (2026-08-14) rewrote that very sentence and extended the
  computed-once haze it justifies to a new dimension, and `aa106c0` (2026-09-09) found it by
  accident, 26 days on, with the slider inert in two dimensions. This entry first said
  `2d2fbbc` wrote the premise; `git log -S` shows it only kept it, which is the case that
  matters: a survey rejecting "code predated the decision" would have rejected this one, and
  the failure is an edit made inside a premise the decision had already broken. The
  operator reports further cases in adversary's memory management, caught when the model
  re-read the ADR mid-session; they never reached git and a keyword search of the transcripts
  could not recover them. A survey of 1,174 commits (adversary and boxel) produced 16
  candidates, of which 13 were rejected: the code predated the decision, was written the same
  day, or the decision itself was incomplete. That last class, a wrong or partial ADR, is real
  and is not something injection touches. **The design question the incident sets:** the edit
  landed in a *consumer* of the decision, made while building an unrelated feature, so the
  ADR must say how scope is derived. This entry first said globs over implementing files would
  have missed it and only the ADR naming `Sky.ts` would have caught it; both are wrong. The
  ADR names `Sky.ts` only about shadows, and the commit that added it touched `Sky.ts`.
  Measured at `2d2fbbc^` (195 source files), whether each derivation governs `Sky.ts`, and
  how many files it governs: paths the ADR names, no, 3; files the deciding commit touched,
  yes, 15; named paths plus their one-hop importers, yes, 14; files mentioning the decision's
  identifier (`renderDistance`), yes, 6. One incident cannot rank the three that pass.
  Steps, in order: (1) measured 2026-11-09, result below.
  (2) written 2026-11-09 as ADR-0030, which departs from this plan twice and argues both: no
  generated reverse index, and delivery once per session and decision rather than per path.
  (3) Build it as a slice: `slices/0031-governs-delivery.md`, written 2026-12-10 after
  measuring that the session id survives compaction and that a subagent's hook sees its
  parent's session id, so delivery is keyed per context; built 2026-12-10, with a live probe
  of the deny recorded under the slice's As built. (4) Pilot it in boxel, replaying the
  `boxel:ADR-0224` change with injection on as the Definition of Done. Since slice 0033
  boxel needs the release that vendors the hook scripts, `--update --apply`, and the plugin
  installed in its clone. Backfill is
  incremental: new decisions plus the most cited old ones, with files governed by nothing
  reported, not failed (ADR-0027, ADR-0012).
  **Step 1, measured** (client 2.1.236, `claude-sonnet-5`, `claude -p` in a scratch repo
  holding this repo's 29 ADRs as noise plus one real ADR whose rule the first write either
  obeys or not; 24 runs, the 7 first cut off by the account's session limit rerun after it
  reset): `MultiEdit` no longer exists; only `Edit` and `Write` remain to match.
  **`additionalContext` from `PreToolUse` does not reach the model before the edit lands**: it
  arrives attached to the tool result, after the write (the model, unprompted: "a hook fired
  after the edit"). A violating write landed first in 9 of 9 runs and was repaired afterwards
  in 8. **A `permissionDecision: deny` does**: the write is blocked, the reason is the tool
  result, and the model read the ADR and re-issued a compliant edit in 9 of 9; exit 2 did the
  same in 3 of 3 but reaches the model framed as a "hook error", so deny is the channel. The
  control (ADR present, no hook) complied in 0 of 3, which reproduces the incident. A first
  canary naming an ADR with no file was refused as prompt injection in every channel, so an
  injected id must name a path that resolves. Cost: the hook process takes 0.02 s; a governed
  first edit costs about 2 more turns and 6 s over the control (5.0 against 2.7 turns, 11.3
  against 5.6 s, fresh sessions), most of it reading the ADR, which is the cost of obeying it.
  Dollars moved 5 cents within one batch and 50 across batches, so prompt-cache state, not the
  hook, sets them. **What step 2 must argue:** a deny looks like the gate ADR-0027 forbids. It
  is delivery only if it fires once per session and path and always lets the retry through,
  because the hook cannot judge compliance (the probe blocked first attempts regardless) and
  must not try.
- [bug] Two edits to files governed by the same decision, issued in one parallel batch, let
  the second through unread: `pre-edit-governs.mjs` records a decision as delivered when it
  denies, so the batch's second `PreToolUse` finds the marker and allows, before the model
  has seen the first deny. Found by the slice 0031 adversarial pass, 2026-12-10; shown with
  two sequential calls, and the batch itself is inferred from how the client runs hooks, not
  yet observed. The fix records delivery when the decision file is read (a `PostToolUse` on
  `Read`), which changes ADR-0030 decision 6 and needs a cap on repeated denies so a model
  that never reads cannot loop, the re-entry ADR-0027 rejected. Measure the batch first.
- [decision] ADR-0011 says a slice is mutable until merge, but the pre-commit hook's
  immutability check freezes a slice body at its first commit, since it compares each commit
  with its parent and cannot tell an unmerged slice from a merged one (ADR-0019). Hit
  2026-12-10: slice 0031 was committed before its code, as design-first asks, and its
  `## As built` could not replace the placeholder line, which stays in the body. Decide which
  rule yields: exempt slices absent from the default branch, or write a slice's placeholder
  as nothing so As built only ever appends (ADR-0011, ADR-0019).
- [deferred] `slices/` directory and the ADR/slice split apply to **new** documents only.
  boxel's existing 130 keep `type:` in frontmatter instead — a physical split would
  rewrite 567 cross-references for no additional query power (ADR-0002).
- [feature] gamatar still has no verify script despite the same untestable-render problem
  as boxel: nothing renders an avatar headlessly and leaves an artifact to look at. Its
  `scripts/` now exists (the vendored linter landed there 2026-07-22), so this is the
  script itself, not the scaffolding (ADR-0004).
- [feature] `/init-method` needs a survey step to supply the architectural `type:` set.
  `migrate-adrs.mjs` now takes it as `--arch=id,id,...` (default: boxel's 22-id survey),
  proven on gamatar's all-architecture corpus — but a fresh repo still has no set, so init
  must prompt for or detect it and pass `--arch`. Without that, everything defaults to
  `slice` (ADR-0003).
- [feature] `/init-method` should walk the operator through every choice setup needs, in
  one guided step, instead of leaving each to be discovered: whether to install the
  lifecycle layer (the `PostToolUse` lint, the `SessionStart` digest and, since slice 0031,
  the `governs:` delivery hook), the architectural `type:` set from the survey item above,
  and the `pre-commit` framework composition it already detects (ADR-0008). Raised
  2026-12-10. Unblocked by slice 0033: the opt-in is installing the plugin (ADR-0032), and
  the installer already prints the two commands, so the walkthrough asks whether to run them
  and says the session must restart. Build it as its own slice (ADR-0027, ADR-0030,
  ADR-0032).
- [audit] 4 boxel ADRs are `type: batch` by title (`0061, 0070, 0074, 0106`); roughly 8
  more are batches by *content* under ordinary titles, left as `slice` because no textual
  signal separates them — the same absence that motivates ADR-0002. Decide whether batch is
  retired going forward or stays a legitimate kind, and retype the content-batches by hand
  (ADR-0002).
- [feature] A ledger rule for **section loss**: fail when a commit removes a `###`/`####`
  heading from `LEDGER.md`. Every existing rule reads the ledger's *content* — rule 8
  resolves citations — and none notices the file getting smaller, so the one tracker in a
  repo can be silently truncated by a commit that greens every check. Incident (the
  precedent this repo requires before a rule): boxel `1c156b9` deleted its entire
  `### Mobs & AI` section, 78 lines of unrelated worklist, while rewriting one entry two
  sections below; it survived pre-commit, review and a push, and was found nine commits
  later only by running `git log -S` on a line that looked new. Closing an item deletes a
  **bullet**, never a heading, which is what makes the heading set a sound invariant to
  guard — the one legitimate removal is a section whose last item closed, rare enough to
  carry an explicit allowance or a `--no-verify`. Cheap: the hook already reads the commit
  rather than the working tree (ADR-0018), so both sides of the comparison are in hand
  (ADR-0010).
- [deferred] Source-side citation resolve-check: a rule that reads `ADR-NNNN` tokens in
  source comments and fails when the citation does not resolve, the code-site sibling of
  rule 8. Blocked on settling a repo-specific file scope — what counts as source, what is
  vendored/generated and skipped — which the document tree does not have. Decide the scope,
  then ship the rule; until then the presence half is review-only via `/wrap-up` (ADR-0012).
- [bug] R8/R14 and the immutable-body check silently skip **every** qualified citation in a
  repo with no `package.json`. `repoName()` in `scripts/lint-docs.mjs` returns null without a
  manifest, and `localCitations` then yields only unqualified ids, so a self-qualified
  citation with an id that does not exist passes green. Measured in `dupin` 2026-09-10
  (C++/PlatformIO firmware, no manifest by decision, cites `dupin:ADR-0002`): the qualifier
  ADR-0020 introduced to keep vendored citations checkable is exactly what stops being
  checked, in the repos that most need the qualifier. Every fallback has its own cost worth
  arguing on its own terms — a git-remote basename needs a remote, a directory basename means
  a clone renamed on disk stops recognising itself, an explicit field needs somewhere to live
  in a repo that declined a manifest — so this is a citation-rule decision, not a harness one.
  Do not fold it into the R11 item below: that one is a trap for a file that does not exist
  yet, this one is unenforced today (ADR-0009, ADR-0020).
  Second repo 2026-12-12: `adversary` (PlatformIO firmware, 243 decisions) has no manifest
  either. It holds no `adversary:ADR-NNNN` citation yet, so there the hole is latent: the
  first one written goes unchecked.
- [bug] esp32-adv-libs and scrum_master pin Node 20 in CI, below the `>=22.20` that 0.5.0
  declares, so their first CI run after an update runs the method on an engine it does not
  support. Raise their CI's Node before updating them. Found 2026-12-11 by a read-only
  `--check` sweep of the 28 installed repos; nothing in an install compares a repo's CI
  engine with the method's `engines`, which is worth a check of its own (ADR-0006, ADR-0030).
- [bug] `check-governs.mjs` hands its argument straight to `git ls-tree`, so a name that is
  not a tree (`node scripts/check-governs.mjs .`, the natural guess for "check this repo")
  dies with a Node stack trace and a `Buffer` dump around git's one useful line. It fails
  loud, but buried, which is the defect class 0.4.0 removed from the installer.
  `check-immutable.mjs` already resolves its revision with `rev-parse --verify` before use;
  give this script the same refusal, naming the argument and the expected tree-ish. Found
  2026-12-11 verifying the 0.6.0 update in big_bang (ADR-0030).
- [bug] `adversary`'s CI runs none of the method's checks: `ci.yml` runs its own source lints
  but not `lint-docs`, the index check, or the immutable and governs checks, so the local
  pre-commit hook is the only enforcement and a `--no-verify` commit or a clone without the
  hook lands unchecked. Its `.claude/` is also excluded in `.git/info/exclude`, so the hook
  itself is untracked and a fresh clone has none. The method treats the git hook and CI
  together as the floor (ADR-0003, ADR-0027); nothing in an install checks that CI runs the
  linter, which is the same blind spot as the Node-20 item above. Fix in `adversary` with a CI
  job; consider an `--check` warning when no workflow invokes `lint-docs`. Found 2026-12-12
  updating it to 0.6.0.
- [bug] No installed repo's CI runs `check-governs.mjs`. 0.6.0 adds it to the pre-commit hook,
  but each repo's CI workflow is hand-written and the update cannot touch it, so
  `esp32-dragon-ball-radar` (`docs.yml` runs lint, index and immutable) and `contributron` both
  enforce governs locally only. It is latent while no decision there carries `governs:`; the
  first one written is checked only by a hook a `--no-verify` commit skips (ADR-0003, ADR-0030).
  Fix once in stele rather than per repo: ship the CI job as a template the installer and
  `--update` keep current, or have `--check` warn when no workflow invokes each hook check. Same
  blind spot as the `adversary` item above. Found 2026-12-13 updating `esp32-dragon-ball-radar`.
- [bug] The vendored pre-commit hook has no place for a repo's own commit-time check, so a repo
  that needs one edits the hook, and `--update` then deletes the check without saying so: the
  dry run reports only "update from toolkit". `esp32-wifi-sapper` put its artifact-privacy guard
  (`esp32-wifi-sapper:ADR-0049`, real BSSIDs and MAC-derived names) in the hook as step 4; updating to 0.6.0
  would have dropped it to pre-push and CI only, so a real identifier could be committed
  locally. `--check` had flagged the hook as drifted all along, which named the symptom and not
  the missing extension point (ADR-0003, ADR-0018). Its 0.6.0 update is held until the hook
  gains one. Found 2026-12-13. ADR-0034 adds the extension point; what remains is the report:
  `--update` should say an overwritten hook carried local edits and name
  `scripts/pre-commit-local.sh` as their place, which needs a record of what the toolkit last
  shipped for machinery, as `.claude/.stele-vendored.json` already keeps for commands.
- [bug] `/init-method --check` reports the hook as never installed when the target is a linked git
  worktree. `.git` is a file there, so the literal `.git/hooks/pre-commit` path never exists.
  Seen on bida-ia updating to 0.7.0 (2026-12-14): the pre-commit framework was installed in the
  shared hooks directory and `--check` still said no hook runs at all. Ask git for the path with
  `git rev-parse --git-path hooks/pre-commit`, which also covers `core.hooksPath`. (ADR-0008)
- [bug] `--update` can turn a repo's own lint red while reporting `0 problem(s)`. Since 0.6.0 it
  vendors plain JS into `.claude/hooks/*.mjs`, and an ESLint config that uses type-checked
  linting (`projectService`) and ignores only `scripts/**` fails to parse it. Measured on
  storylet updating to 0.6.1 (2026-12-14): `npm run lint` went from green to 3 parsing errors,
  one per hook script, fixed there by also ignoring `.claude/hooks/**`. particles has an ESLint
  config and is unaffected. Decide whether the update should detect an ESLint config and name
  the ignore, or the README should say so (ADR-0032).
- [bug] The vendored pre-commit hook's header names `.github/workflows/docs.yml` as the CI
  backstop, which is this repo's file name, not a consumer's: `esp32-wifi-sapper` runs its
  guards from `ci.yml`, and several repos run none (see the `adversary` and governs-in-CI items
  above). Vendored text must not assert a fact about the target repo it cannot know
  (ADR-0020). Found 2026-12-13 updating `esp32-wifi-sapper`.
- [bug] R11 (`harnessWiring`) enforces nothing in a repo with no `package.json` — it returns
  early on the missing manifest, so an unwired `*-verify.mjs` sitting in `scripts/` reports
  green. The ADR-0021 shape again: the rule shipped, the file it reads was never there.
  Measured in `dupin` 2026-09-10, whose single named entry point is a `Makefile`; it has no
  verify scripts today, so the hole is a trap laid for the first one — the state ADR-0004 was
  written against. It cannot be fixed downstream: `scripts/` and `.claude/hooks/` appear
  nowhere in `.claude/.stele-vendored.json`, so `--update` re-copies the linter unconditionally
  and a local edit is drift, not adaptation (ADR-0006). Design settled 2026-09-10, replacing
  the handoff brief this entry absorbs: **wired means the basename appears in a declared
  entry-point file**, whichever file that is, token-scanned whole on the same separator the npm
  branch splits on — *not* a recipe-line parser per format. A Makefile grammar misses
  `VERIFY := scripts/a-verify.mjs` used as `$(VERIFY)`, a wrong red, to buy protection against
  a basename mentioned but not run, which is rare and benign; and it buys that once per runner,
  with `justfile`, `Taskfile.yml`, `Rakefile` and `pyproject.toml` each wanting their own ten
  lines, which is the surface ADR-0025 exists to argue about. Scanning the whole file also
  collapses the "neither entry-point file exists" case into the rule itself. Keep the
  `pkg.scripts` branch as it is: it is more precise than a whole-file scan of JSON and already
  covered. Both scope lists gain the entry-point filenames — `READ_SCOPE` and the `git archive`
  list in `.claude/hooks/pre-commit`, held equal by `test/read-set.test.mjs` — or the hook
  grades a file it never extracted (ADR-0021, ADR-0018); tests come from the spec, not the
  implementation (ADR-0024). Carrying it downstream needs `--update`, which also clears two
  vendored fixes `dupin` is behind on, after which `dupin` flips its invariant 2 from pending
  to a `verified_by` declaration. Related, found while measuring: `dupin`'s vendored comments
  in both files promise a `test/read-set.test.mjs` that does not exist there and could not run
  if it did (its `test/` holds Unity suites) — a vendored comment claiming a guard the
  installed repo lacks is the same class of defect as the inert rule (ADR-0004).
- [feature] Build `scripts/gen-capability-index.mjs`: a best-effort, zero-dependency scanner
  that reads exported functions/classes/constants and emits `docs/CAPABILITIES.md` (a
  Generated doc), so an assistant can grep what reusable logic exists before writing its own.
  Opt-in by wiring into `package.json`; design settled, build outstanding — needs the export
  scanner and its regression fixtures (ADR-0013).
- [feature] A planner agent beside the reviewer: read-only, it takes an issue or a task, reads
  `adr/INDEX.md`, the decisions whose `governs:` match the files it expects to touch, the
  relevant slice and `LEDGER.md`, and returns a plan that cites each decision it obeys. It is
  the navigator of symfony-base-project's `.opencode/prompts/` with the Symfony conventions
  taken out, by the same rule as the reviewer: it carries no rules, only where they are.
  Deferred until the reviewer has shipped and proven the shape; the driver and the
  pair-programmer were rejected, not deferred (ADR-0037).
- [deferred] Decide whether the adversarial pass earns a `## Adversarial review` required
  section on slices, a sibling of R12/R13 (R14 is now taken — ADR-0020). Deliberately not
  shipped with the ADR:
  this repo's precedent is that a rule follows the incident, and the practice has zero runs
  behind it. Revisit after several triggered passes, citing what they found and what the
  finding-to-noise ratio actually was — if it earns a rule, that rule is its own ADR
  (ADR-0017).
  **Run 1 (2026-07-27, `a165fa1~1..75d36ae`, Sonnet 5):** 2 findings, both reproduced, both
  fixed — an unhandled `RangeError` that killed the linter on `date: 2026-00-01`, and R8/R14
  reading an ordinal inside a URL as a citation, which blocked a correct commit with advice
  that cannot be followed. Zero rejected, so no code-site rejection notes were needed. Both
  sat in machinery the author had just audited by hand and published. One run, so no ratio
  yet; two more before deciding.
  **Run 2 (2026-07-28, uncommitted ADR-0023 diff, Sonnet 5):** 2 findings, both the same
  governance defect from two angles, reproduced and fixed — the draft reversed ADR-0007 on
  whether a command difference may fail `--check` while filing itself as an unrelated new
  decision, leaving two accepted ADRs asserting contradictory permanent claims. Fixed by
  making it a supersession. Seven probes were **rejected** with reasons (corrupt-record
  recovery, orphaned record entries, READ_SCOPE interaction, vendored citation
  qualification, `--force` validation, dry-run suppression, mutant coverage), so the
  finding-to-noise ratio was 2 real to 7 correctly-dismissed — and the dismissals were
  cheap because it reproduced each one. Notably the author had *prompted* the reviewer to
  check the exact question it caught, and had still shipped the draft: the value was not
  novel insight but an unmotivated reader acting on it.
  One pre-existing crash it surfaced and correctly ruled out of scope has since been fixed
  (0.4.0), which is why no separate entry for it remains below.
  **Run 3 (2026-07-30, uncommitted ADR-0024 diff, Sonnet 5, correctness brief):** **zero
  findings.** The reviewer traced the five-state classifier over the new adaptable-doc path,
  installed into a scratch repo and committed through the resulting hook, checked the
  `docs/` read-scope against both the linter and the hook, and independently confirmed each
  new test fails when the production change is reverted. It reported that it could not
  construct a state producing a wrong output, a crash, or a corrupt record — a null result,
  reported as one rather than padded. Nothing to reject, so no code-site notes were needed.
  Three runs now exist (2 real + 2 real + 0, against 7 correctly-dismissed), so the
  precondition on this item is met and the rule question is decidable.
  **Run 4 (2026-07-31, uncommitted 0.4.0 diff, Sonnet 5, correctness brief):** 2 findings,
  both reproduced, both fixed. The first is the sharpest result yet: the change under review
  *was* a crash fix — a refusal replacing an `EISDIR` stack trace — and the reviewer found the
  refusal itself threw a raw `ENOTDIR` when an ancestor of a managed path was a file, because
  `throwIfNoEntry: false` suppresses `ENOENT` and nothing else. The same defect, reintroduced
  one level up, inside its own fix, in two modes that write nothing and are advertised as safe
  to run. The second was a pre-existing `EACCES` on an unreadable managed file, out of the
  change's scope but inside the new function's stated claim, so it was fixed rather than
  logged. Zero rejected, so no code-site notes were needed. First run under the
  no-sub-delegation instruction this same commit adds to the brief; it read its own files,
  reproduced both findings with commands, and returned in one pass.
  **Run 5 (2026-08-01, uncommitted ADR-0026 diff, Sonnet 5, correctness brief):** 3 findings,
  all reproduced, all fixed — the highest count yet, and all three in the git-reading half of a
  new generator whose pure half was already covered by tests and two mutants. A lightweight tag
  was published as a release, contradicting the script's own header; an annotated tag on a blob
  crashed with `fatal: ambiguous argument ''` and a stack trace; and a tagged branch merged in
  later had its commits listed under two releases, which `--check` could never notice because it
  compares the file against the same generator that produced it. Zero rejected. The pattern
  across runs 4 and 5 is worth naming: both changes were reviewed *because* they added a check,
  and in both the defect was in the checking code rather than in what it checked.
- [bug] Every repo already running an install carries the twenty misrouted bare citations in
  its vendored `.claude/commands/*.md` and `CLAUDE.md` — gamatar and boxel both. Nothing in
  those repos can detect it, so each needs `/init-method --update` and a re-read of its
  scaffolded `CLAUDE.md`, which `--update` does not overwrite (ADR-0020).
  `.claude/hooks/pre-commit` joined the same list on 2026-09-09: it carried seven bare
  citations of its own, in the comments an operator reads precisely when a commit is
  blocked, and it sits in the installer's byte-identical `VENDORED` set — so until each repo
  updates, `--check` reports it as differing, correctly. The directory had been outside the
  vendored-citation guard entirely, which is why the defect the guard's own header describes
  was sitting in the hook's. The five vendored scripts in `scripts/` joined it on 2026-12-15,
  found by bida-ia's reviewers: 91 bare citations, including the messages an operator reads
  when a commit fails, such as `check-governs.mjs` saying "supersede it (ADR-0030)", which in
  bida-ia names a slice about password-reset tokens. Fixed at the source in 0.7.1 and now under
  the guard; each installed repo still carries the old copies until it updates.
- [bug] The install preflight checks read permission only, so a managed file that is
  readable but not writable passes it and then crashes with a bare `EACCES` from
  `writeFileSync` — the same stack-trace-instead-of-a-path defect the preflight exists to
  remove, on the write side. Not fixed with the read side because refusing on write
  permission would reject a read-only vendored file that already matches the toolkit and
  needs no write at all, which is a legitimate install; the fix is to check writability only
  where a write is actually about to happen (ADR-0006).
- [decision] `global/CLAUDE.md` and the shipped `docs/quality-bar.md` now carry the same
  rules twice. The shipped bar is the method's standard; the global file is the operator's
  personal one and governs repos with no install, so ADR-0024 deliberately left it alone
  rather than change a machine-level file on its own initiative. Decide whether the personal
  file shrinks to identity and routing and cedes the bar to the method, or stays whole and
  the two are knowingly parallel. Neither is checkable, so whichever is chosen gets written
  down (ADR-0024, ADR-0005).
  First real case 2026-12-11: the 0.5.0 update vendored `docs/quality-bar.md` into boxel,
  whose `CLAUDE.md` still placed the bar in the global file with "no sync path". The
  operator chose the shipped bar there and boxel's `CLAUDE.md` now cites it; every install
  older than ADR-0024 carries the same contradiction until its update.
- [deferred] Three of this repo's own reinventions predate the rule that now governs them and
  do not satisfy it: the doc linter (`adr-tools`, `log4brains`), the index generator, and the
  vendor/update mechanism (a package manager). ADR-0022 satisfies the rule for the mutation
  runner — a named cost plus a measured build — and no record does the same for the other three;
  the zero-dependency property is asserted in ADR-0003 but never priced against what the
  existing tools would have cost. Either write that comparison or record that the choice was
  made without one. Not fixable by asserting here that it was obviously right, which is what an
  unmeasured departure always feels like from inside (ADR-0025).
- [audit] 36 boxel ADRs carry dated `## Amendment` blocks. The `amended` status covers
  them, but whether an amendment should instead be a superseding ADR is unresolved
  (ADR-0002).
- [deferred] Rules 8 and 14 check that a cited `ADR-NNNN` resolves to a document that
  exists, not that it is the decision the author meant, so renumbering an ADR leaves every
  missed citation pointing, green, at whichever decision now owns the old id. Measured on a
  real corpus (bida-ia !63): an MR's new bida-ia:ADR-0061 collided with `main`'s bida-ia:ADR-0061; R2 caught
  the duplicate id on a trial merge, but once the MR's ADR was renumbered to 0066 with four
  prose citations left at `bida-ia:ADR-0061`, lint, `--check` and the tests all passed while those
  four citations silently meant the other decision. Decide whether the hook should flag
  citations of an id whose document was renamed or re-identified in the same commit (ADR-0020).

## Resolved

Entries move out of "Open" by deletion. A narrative of what merely *happened* belongs in
the git log; what belongs on an open item is evidence it cannot be re-derived later —
a measured result, a reproduction, a finding-to-noise count the eventual decision turns
on. Keep that with the item while it is open, and move it into the ADR or slice that
closes it. What this file is not is a record of completed work.
