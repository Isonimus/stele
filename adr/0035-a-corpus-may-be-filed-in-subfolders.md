---
id: '0035'
title: "A corpus may be filed in subfolders, and the linter reads every level or says which it could not"
type: architecture
status: accepted
date: 2026-12-14
supersedes: []
superseded_by: []
governs:
  - scripts/lint-docs.mjs
  - test/lint.test.mjs
---

# ADR-0035: A corpus may be filed in subfolders

## Context

`loadDocs` reads `adr/` and `slices/` one level deep and keeps entries ending in `.md`. A
subfolder does not end in `.md`, so it is skipped without a word. The records inside are never
linted, never reach the index, and do not count as known ids, and the run can still exit 0.

bida-ia holds a backend and a frontend, and files its decisions under `adr/backend/` and
`adr/frontend/` (bida-ia:ADR-0001). It patched its vendored linter to walk the tree. On
2026-12-14 a trial 0.6.1 update in a throwaway clone overwrote that patch: the linter saw 9 of
54 ADRs and reported 393 errors, most of them citations to records it could no longer see.

The toolkit already disagrees with itself here. `check-immutable.mjs` and `check-governs.mjs`
list records with `git ls-tree -r`, which is recursive, so a nested record has its body
protected and its globs checked while the linter does not know it exists.

## Decision

**`loadDocs` walks every level under `adr/` and `slices/`.**

1. **The folder is filing, not meaning.** A document's `kind` is its top-level directory, so
   `adr/backend/0007-x.md` is an ADR like any other. Scope gets no frontmatter field: the
   directory already states it, and a second copy could disagree.
2. **Ids stay unique across the whole corpus.** `ADR-NNNN` must name one record without saying
   which folder it is in. R2 already compares every loaded document, so it needs no change.
3. **A folder that cannot be read is an error, R17.** Walking makes an unreadable subfolder
   reachable for the first time. Throwing would hide every other finding (ADR-0021), and
   skipping would repeat the defect this record fixes, so the run continues, names the folder
   and fails. bida-ia calls this rule R16, which here is already the `governs` rule (ADR-0030).
4. **A symbolic link to a directory is reported under R17, not followed.** Following one can
   loop, and in the hook its target may be outside the extraction. Skipping it is silence again.
   bida-ia's version skips it, so this is an addition to what it does.
5. **Order is by code unit at each level**, as in the linter's other directory reads, so which
   file R2 calls the duplicate does not depend on locale.

**A setting that lists the folders to read** was rejected. A folder missing from the list would
be invisible, which is the present defect moved into a config file.

**Requiring a flat corpus, with an error on any subfolder,** was rejected. It is loud, but it
forbids a layout that works, and moving a committed record reads to the immutability check as
deleting it, so bida-ia could not comply without bypassing the hook.

## Consequences

- A flat corpus loads exactly as before. Of the installs surveyed on 2026-12-14, only bida-ia
  has nested records.
- A repo with forgotten records in a subfolder sees them linted on its next update, and may go
  red. Those records were unenforced, so that is the rule working.
- The index, R8 and the edit-time `governs` lookup all use `loadDocs`, so they gain nested
  records without a change of their own.
- `docs/` and `.claude/commands/` are still read flat. No repo has needed more, and widening
  them is a separate decision.
