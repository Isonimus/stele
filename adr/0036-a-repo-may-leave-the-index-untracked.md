---
id: '0036'
title: "A repo may leave the generated index untracked by ignoring it, and the checks then skip it"
type: architecture
status: accepted
date: 2026-12-14
supersedes: []
superseded_by: []
governs:
  - .claude/hooks/pre-commit
  - scripts/init-method.mjs
  - test/pre-commit.test.mjs
---

# ADR-0036: A repo may leave the generated index untracked

## Context

The vendored hook runs `build-index.mjs --check` on every commit, so `adr/INDEX.md` must be
committed and current. In a repo with several developers that makes it a conflict on every
branch that adds a record: each one rewrites the same count line and appends at the end of the
same table. The resolution is always to regenerate the file, so the conflict tells nobody
anything.

bida-ia stopped tracking the index for that reason and removed the check from its vendored hook
(bida-ia:ADR-0691). An update restores the check. The index is not in the commit, so the check
compares the corpus with nothing and every commit fails.

The check exists to stop a committed index from drifting from its corpus. An index that is
never committed cannot do that.

## Decision

**The index check is skipped when git ignores `adr/INDEX.md` and does not track it. In every
other case it runs as before.**

1. **`.gitignore` is the declaration.** A repo that stops tracking a generated file has to
   ignore it anyway, so the opt-out needs no setting of its own.
2. **`git check-ignore` answers both halves.** It does not report a tracked path as ignored, so
   an index that is ignored but still tracked is still checked.
3. **The hook reads the commit's `.gitignore`, not the one on disk** (ADR-0018). It extracts
   that file and points `git check-ignore` at the extraction.
4. **An index that is missing but not ignored still fails.** Deleting it by accident must not
   turn the check off.
5. **`--check` applies the same test** to the working tree, and says the index is untracked by
   choice instead of reporting it missing or stale. `--update` still writes the file, because it
   is useful on disk and git ignores it.

**Skipping whenever the index is absent from the commit** was rejected: a deletion would disable
the check without anyone choosing it.

**Untracking the index everywhere** was rejected for now. One developer rarely meets the
conflict, and a tracked index can be read on the hosting site without a clone. Tracked stays the
default.

## Consequences

- bida-ia can run the hook unmodified. Its third local change, the check on author number
  ranges, moves to `scripts/pre-commit-local.sh` (ADR-0034).
- `.git/info/exclude` and a personal global ignore file also count, because `git check-ignore`
  reads them. That can skip the check in one clone, and only where the commit has no index.
- The toolkit does not install hooks that rebuild an untracked index after a checkout or merge.
  bida-ia has its own. Whether `/init-method` should offer them, and make this the default for
  team repos, stays open in `LEDGER.md`.
- The vendored `/wrap-up` and `/audit` commands tell the reader to stage or check the index.
  Their text changes with this decision to say that applies when it is tracked.
