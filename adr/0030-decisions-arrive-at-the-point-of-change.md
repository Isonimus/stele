---
id: '0030'
title: "A decision names the files it governs, and arrives as a once-per-session deny before the first edit to one"
type: architecture
status: accepted
date: 2026-11-09
supersedes: []
superseded_by: []
governs:
  - .claude/hooks/pre-edit-governs.mjs
  - scripts/check-governs.mjs
  - scripts/lint-docs.mjs
  - scripts/seed-governs.mjs
  - test/check-governs.test.mjs
  - test/governs.test.mjs
  - test/seed-governs.test.mjs
---

# ADR-0030: Decisions arrive at the point of change

## Context

The linter guarantees that the records are well formed. Nothing connects a decision to the
code it governs, so obeying one depends on having read it, which is enforcement by memory one
level above where ADR-0003 removed it.

**The incident.** boxel `75d7ca9` (2026-08-02) wrote into `src/sky/Sky.ts` that "the view
distance and the dimension are fixed for the page's life", true that day. `boxel:ADR-0224`
(2026-08-05) made render distance a live setting and falsified it. `2d2fbbc` (2026-08-14)
rewrote that very sentence while building an unrelated feature and extended the
computed-once haze it justifies to a new dimension. `aa106c0` (2026-09-09) found it by
accident 26 days later, with the slider inert in two dimensions. The edit landed in a
*consumer* of the decision, inside a premise the decision had already broken. A survey of
1,174 commits in adversary and boxel produced 16 candidates and rejected 13 of them, because
the code predated the decision, was written the same day, or the decision itself was wrong. A
wrong decision is real, and nothing here touches it.

**What reaches the model before an edit lands**, measured 2026-11-09 with client 2.1.236 and
`claude-sonnet-5`: 24 runs in a scratch repo holding this repo's 29 ADRs as noise plus one
real ADR whose rule the first write either obeys or not. `LEDGER.md` carries the protocol.

| Channel | Result |
|---|---|
| No hook, ADR present in the repo | complied 0 of 3, which reproduces the incident |
| `PreToolUse` `additionalContext` | violating write landed 9 of 9; arrives with the tool result, after the write |
| `PreToolUse` `permissionDecision: deny` | write blocked; model read the ADR, compliant retry 9 of 9 |
| `PreToolUse` exit 2 | compliant retry 3 of 3, but framed to the model as a "hook error" |
| deny naming an ADR with no file | refused as prompt injection, in every channel |

The hook process costs 0.02 s. A governed first edit costs about 2 turns and 6 s over the
control (5.0 against 2.7 turns, 11.3 against 5.6 s), most of it reading the ADR, which is the
cost of obeying it. `MultiEdit` no longer exists; the edit tools are `Edit`, `Write` and
`NotebookEdit`.

**How scope could be derived**, measured at `2d2fbbc^` (195 source files): whether each
derivation governs `Sky.ts`, and how many files it governs.

| Derivation | Governs `Sky.ts` | Files |
|---|---|---|
| Paths the ADR body names | no | 3 |
| Files the deciding commit touched | yes | 15 |
| Named paths plus their one-hop importers | yes | 14 |
| Files mentioning the decision's identifier (`renderDistance`) | yes | 6 |

One incident cannot rank the three that pass.

**What a reverse index would cost against what it saves.** Reading the frontmatter of all
320 boxel ADRs, the largest corpus this method runs on, takes 11 ms warm and 0.03 s for the
whole node process. boxel titles run 59 bytes at the median, 87 at p90 and 115 at most.

## Decision

**1. An ADR carries `governs:`, a list of root-relative path globs.** It is an eighth field,
which amends ADR-0002's closed seven-field schema; the list stays flat, as that ADR requires.
Matching is Node's `path.matchesGlob`, experimental from 22.5.0 and marked stable in 22.20.0,
so `engines` rises from `>=20` to `>=22.20`: Node 20 reached end of life in April 2026, and
the established matcher is the default over a hand-rolled one (ADR-0025). The linter checks
the shape, which needs only the frontmatter: each entry is a string, not absolute, not
climbing out of the root, and free of `{`, `}` and `,`. The last is forced by the parser,
which splits an inline list on every comma, so `[src/{a,b}/**]` would arrive as two broken
globs; brace alternation is written as two entries instead. The field is optional: an ADR
without it governs nothing, and that is reported by `/audit`, not failed (ADR-0027,
ADR-0012), so backfill can be incremental: new decisions, then the most cited old ones.
Slices do not carry it, because a slice records what shipped, not what later work obeys.

**2. `governs` is mutable, like `status`, while the body is not.** The body asserts what was
decided on a date, which stays true. `governs` asserts where that decision applies *now*, and
paths move. The frontmatter is already outside the immutability check (ADR-0002, ADR-0019), so
this costs no mechanism. A mapping file beside the corpus was rejected: it would be a second
hand-kept tracker of facts about the records, which ADR-0010 allows one of, and it is
`LEDGER.md`. Narrowing `governs` to silence a delivery is possible and shows in the diff, the
same as flipping a status.

**3. Scope is seeded from the deciding commit and then edited by hand.** The seed is the
files changed alongside the ADR in the commit that adds it, minus the records, generated
docs and binaries; the author widens it to globs or trims it. For a new ADR, `/wrap-up`
proposes it from the staged files, since the decision and its code ship in one commit
(`docs/quality-bar.md` §3); for backfill, the same function reads the commit that added the
ADR. It was chosen among the three that pass on cost, not on a measured ranking: git already
holds it, it needs no parser per language (the import graph does), and it does not depend on
a consumer spelling the identifier the way the decision does (the mention search does, and
fails silently when one does not). **Its known blind spot** is a consumer written *after*
the deciding commit, in a file that commit never touched. The seed does not cover it; only a
widened glob does. The boxel pilot replays `boxel:ADR-0224` with this seed as its first
test.

**4. A glob in an in-force ADR that matches no file fails the commit, checked by a sibling
script, not a lint rule.** In force means `accepted` or `amended`; a superseded decision no
longer governs, so its globs may rot. A dead glob is a delivery that stopped without a sound,
the same failure as R14 and R15 reporting green for a release because they never opened a
file (ADR-0021). No dead glob has happened yet: all 15 paths `boxel:ADR-0224` touched still
exist two months on. So the check rests on the failure class, not on an incident of its own,
and says so at its definition. **Where it lives follows ADR-0019.** Whether a glob matches is
decided by the file names of a tree, which the linter cannot see: `lint(root)` is a pure
function over one directory, and the hook hands it a copy of `READ_SCOPE` only, where every
source file is absent and every glob would look dead, or with a fallback, alive. So
`scripts/check-governs.mjs <tree-ish>` lists `git ls-tree -r --name-only` and matches the
globs against it, beside `check-immutable.mjs`: the hook calls it with the tree it wrote, CI
with `HEAD`. `lint(root)` stays pure and `READ_SCOPE` is unchanged, because the check reads
names from git, never from the copy. It has no working-tree mode, so no run can disagree
with the hook about it: a glob that matches only an untracked file fails until the file is
added, in every run.

**5. No generated reverse index.** The ledger entry planned one, and the measurement above
removes its reason. Expanded to file paths, it would change on every source file added or
renamed, read outside `READ_SCOPE`, and make the index check fail on commits that touch no
record. Kept as globs, it is the frontmatter sorted the other way. Computing the answer at
the point of use costs 11 ms on the largest corpus. One exported function in
`lint-docs.mjs`, the in-force decisions governing a path, serves the hook and any client
without one, the way the post-edit hook already asks `inReadScope` rather than restating it.

**6. Delivery is a `PreToolUse` deny, once per session and decision, and the retry always
passes.** Matcher `Edit|Write|NotebookEdit`. When the target path is governed by an in-force
decision not yet delivered in this session, the hook denies with a reason that lists each such
decision's id, title and file path, and asks for it to be read before editing. It then records
those decisions as delivered, so the retry, and every later edit they govern, passes.

- **Why deny, when ADR-0027 rejected one.** That deny would have judged an edit,
  reimplementing `check-immutable.mjs` on the wrong inputs. This one judges nothing: it
  reads no content of the edit and cannot block the same edit twice, so its only effect is
  order, read and then write. It is delivery, not a gate, and it is not enforcement; with
  the layer off, every rule is enforced exactly as before. The probe blocked first attempts
  whatever their content, which is the design rather than a flaw: the hook cannot tell
  compliance and must not try.
- **Why not `additionalContext`.** It arrives after the write: 9 of 9 violating writes landed.
- **Why not exit 2.** It works, but tells the model its hook broke, which invites it to work
  around the hook instead of reading the decision.
- **Why per decision, not per path, as the ledger entry first had it.** The seed in boxel
  governs 15 files; per path, an edit across them is 15 denies to deliver one decision. The
  delivered set is cleared when the context is compacted, because a compacted session may no
  longer hold what it read.
- **The payload is ids, titles and paths only,** capped at 1 KB per deny with the number and
  its reason in the script (ADR-0027 decision 3): about eight boxel decisions at p90 titles.
  Past the cap the reason names the count and the query, never ADR bodies (about 10 KB each
  in boxel).
- **Every id names a file that resolves.** The canary that named a missing file was refused as
  prompt injection in every channel; the function in decision 5 returns only paths that exist.
- **If the delivered set cannot be read or written, the hook allows the edit and exits with a
  non-blocking error** the operator sees. A deny it cannot record would repeat forever, which
  turns delivery into the indefinite re-entry ADR-0027 rejected for `Stop`.

**7. It is part of the opt-in lifecycle layer** (ADR-0027 decision 5), and amends ADR-0027
decision 2, which named exactly two jobs, with a third: delivered at the point of change.
Decision 1 of ADR-0027, the boundary, is unchanged, which is why this amends rather than
supersedes it.

**Rejected, so the next fresh reader need not raise them (ADR-0012):** a database and vector
search, for the reasons the ledger entry records (git is the store the immutability check and
the commit-based hook already depend on, and top-k retrieval misses silently and ranks a
superseded decision as readily as its successor); scope by named paths only, which misses the
incident; scope by import graph or identifier mention, for the costs in decision 3; and a
generated reverse index, decision 5.

## Consequences

Under this ADR, a decision reaches an edit to a file it governs without anybody remembering
to read it, and costs about 2 turns and 6 s the first time per session. Nothing new is
enforced. The check in decision 4 holds the mapping, not obedience, and obedience stays with
review and the adversarial pass (ADR-0017). A decision whose `governs` is wrong or too
narrow is delivered to the wrong files or to none, silently; `/audit` reporting ungoverned
files is the only thing that surfaces it, and it reports rather than fails.

The measurements are one client version, one model and one incident. The deny channel is a
reading of the client's current behaviour, and a client that starts injecting
`additionalContext` before the write would make the cheaper channel correct. The slice
re-measures on the version it ships against.

The engines floor rises to Node 22.20, which is a breaking change for any consumer on an
older Node and goes in the changelog as one.

Three costs of the delivery are named rather than solved. A glob as broad as `**` is legal
and costs one deny per session for that decision on any edit; nothing bounds it but review.
Two parallel edits to governed files can each be denied before either records delivery,
which costs one extra deny and blocks nothing, since both retries pass. And if a subagent
shares its parent's session id, it inherits the parent's delivered set and edits without the
deny, having never read the decision; the slice measures which ids a subagent hook sees.

Not decided here: the build, which is a slice, and whether the session id survives
compaction, which decision 6 assumes when it clears the delivered set on compaction; the
slice measures it before relying on it.
