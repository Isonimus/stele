---
id: '0034'
title: "The vendored pre-commit hook runs one repo-owned local check from the commit, so a repo never edits the hook to add its own"
type: architecture
status: accepted
date: 2026-12-13
supersedes: []
superseded_by: []
governs:
  - .claude/hooks/pre-commit
  - test/pre-commit.test.mjs
---

# ADR-0034 — The vendored hook runs a repo-owned local check

## Context

The pre-commit hook is vendored machinery: `--check` requires it byte-identical to the
toolkit, and `--update` overwrites it (ADR-0003, ADR-0006). Nothing in it gives a repo a
place for a commit-time check of its own, so a repo that needs one has a single option, which
is to edit the hook.

`esp32-wifi-sapper` did exactly that. Its `esp32-wifi-sapper:ADR-0049` guard keeps real BSSIDs
and MAC-derived SoftAP names out of committed artifacts, and it runs as a fourth step inside the
vendored hook, written to check the committed tree rather than the working tree for the
ADR-0018 reason (its 2026-09-21 amendment). On 2026-12-13 the 0.6.0 update would have replaced
that file with the toolkit copy and dropped the guard. The dry run said "update from toolkit"
and nothing else. The repo's pre-push hook and CI still carry the guard, so nothing would have
reached the remote, but a real identifier could have been committed locally, and removing it
then means rewriting history.

`--check` had reported the hook as drifted for months. That diagnosis was correct and
useless: it named the edit and offered no shape the edit could have taken instead. A repo
that needs a commit-time check will edit the hook again, every update will delete it again,
and the only warning is a line in a report that already says "drifted".

## Decision

**The vendored hook runs `scripts/pre-commit-local.sh` from the commit, after its own checks,
when the commit contains one.**

```sh
# 5. The repo's own commit-time check, if the commit carries one (stele:ADR-0034).
if [ -f "$staged/scripts/pre-commit-local.sh" ] || [ -L "$staged/scripts/pre-commit-local.sh" ]; then
  sh "$staged/scripts/pre-commit-local.sh" "$tree" "$staged"
fi
```

The `-L` test exists because the extraction holds only the read scope: a committed symlink to
a file outside `scripts/` dangles there, `-f` reads false, and the commit would pass with the
check never run. With `-L` the hook hands it to `sh`, which fails on the missing target. A
symlink inside `scripts/` resolves and runs normally.

1. **One file, under `scripts/`.** Every installed repo tracks `scripts/`, because the hook
   refuses a commit that lacks its checkers there, and the hook already extracts that
   directory, so the file is in `$staged` at no extra cost. `.claude/hooks/` was rejected:
   `adversary` and `dupin` exclude `.claude/` from tracking, so a local check placed there would
   never be in the commit and would be skipped without a word. A directory of checks
   (`pre-commit.d/`) was rejected as generality with no present need: one script can call as
   many as it likes.
2. **The committed copy runs, not the working tree's** (ADR-0018). A check staged broken and
   fixed on disk would otherwise pass the commit it is supposed to grade. A local check that
   exists on disk but not in the index therefore does not run, which is the same rule every
   other check obeys.
3. **It is given the tree, the extraction, and the repo root as working directory.** `$1` is
   the tree id from `git write-tree`, so the check can extract whatever it reads with
   `git archive "$1" -- <path>`; `$2` is the directory holding the read scope, so it can run
   the committed copy of a script in `scripts/` without extracting it twice. This is the
   interface `esp32-wifi-sapper`'s step 4 already uses, which is the evidence it fits.
4. **`sh`, not the executable bit**, for the reason ADR-0029 gives: a copy or archive can drop
   the bit, and `sh` does not depend on it.
5. **A non-zero exit blocks the commit**, through the hook's `set -e`, exactly as the stele
   checks do. An absent file is the normal case and runs nothing. That is not a masked
   failure: there is no check to fail.
6. **It runs last.** A repo check never masks a stele verdict, and an operator fixing a red
   corpus sees stele's report first.
7. **The local check is not a stele rule, so ADR-0021 does not bind it.** ADR-0021 keeps the
   linter and the hook reading the same paths, because a linter rule that read outside the
   extraction would go dark in the hook. A local check extracts its own inputs from `$1`, so
   it cannot read a path the hook failed to extract, and the read-set test is unchanged.

**Making the hook adaptable instead**, kept on update when edited, the way commands are
(ADR-0023), was rejected. A command a repo adapted stays useful when it misses an update. A
hook that missed one does not: an adapted hook kept through 0.6.0 would never have gained the
governs check, and nothing would have said so.

The same change removes `.github/workflows/docs.yml` from the hook's header. That is this
repo's file name, and vendored text must not assert a fact about a target repo it cannot know
(ADR-0020).

## Consequences

- A repo moves a check it added to the hook into `scripts/pre-commit-local.sh`, and the hook is
  byte-identical again, so `--check` goes green and `--update` has nothing to delete.
- The composed framework shape (ADR-0029) runs the vendored hook, so it gains the local check
  without a change.
- CI can run the same file as `sh scripts/pre-commit-local.sh "$(git rev-parse 'HEAD^{tree}')" .`,
  since a CI checkout already is the commit; how a repo wires its CI stays the repo's choice.
- ADR-0018's limit applies unchanged: a partial-path `git commit -- <path>` builds a tree the
  hook cannot see, so the local check grades the index there too, and CI is the backstop.
- The installer neither creates nor inspects the file. It is the repo's, and `--update` never
  touches it.
- An update that still finds a drifted hook still overwrites it. `--update`'s dry run should
  say that the overwritten copy had local edits and name this file as their place; that is a
  change to the installer's report, tracked separately in `LEDGER.md`.
