// Behaviour fixtures for the pre-commit hook (ADR-0018). Run: node --test
//
// These drive real `git commit` in throwaway repos rather than calling the checks
// directly, because the defect under test is not in either check — both are correct — but
// in *which bytes the hook hands them*. Only an actual commit can tell the working tree
// and the index apart, so a test that invoked lint-docs.mjs itself would pass against the
// broken hook and prove nothing.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync, symlinkSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { initMethod } from '../scripts/init-method.mjs';

const TOOLKIT = dirname(dirname(fileURLToPath(import.meta.url)));

const adr = (id, extra = '') => `---
id: '${id}'
title: "Decision ${id}"
type: architecture
status: accepted
date: 2026-01-01
supersedes: []
superseded_by: []
${extra}---

# ADR-${id} — Decision ${id}

## Context
## Decision
## Consequences
`;

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' });

/** Attempts a commit. Returns { ok, output } instead of throwing, because the hook
 *  rejecting the commit *is* the assertion in most of these tests. */
function tryCommit(cwd, message) {
  try {
    return { ok: true, output: git(cwd, 'commit', '-q', '-m', message) };
  } catch (err) {
    return { ok: false, output: `${err.stdout ?? ''}${err.stderr ?? ''}` };
  }
}

/** An installed repo with the hook live and one committed ADR. Removed on exit. */
function installedRepo() {
  const root = mkdtempSync(join(tmpdir(), 'pre-commit-'));
  const target = join(root, 'repo');
  mkdirSync(join(target, 'adr'), { recursive: true });
  git(target, 'init', '--quiet');
  git(target, 'config', 'user.email', 'test@example.com');
  git(target, 'config', 'user.name', 'test');
  writeFileSync(join(target, 'adr', '0001-decision-0001.md'), adr('0001'));

  const { problems } = initMethod({ target, toolkit: TOOLKIT, apply: true });
  assert.equal(problems, 0, 'the fixture repo must install cleanly');

  git(target, 'add', '-A');
  const first = tryCommit(target, 'base');
  assert.ok(first.ok, `the base commit must pass the hook:\n${first.output}`);

  process.on('exit', () => rmSync(root, { recursive: true, force: true }));
  return target;
}

test('a commit whose staged content is broken is rejected, even when the working tree is clean', () => {
  const target = installedRepo();
  const path = join(target, 'adr', '0002-decision-0002.md');

  // Staged: superseded with nothing to point at — an R6 error.
  writeFileSync(path, adr('0002', 'superseded_by: []\n').replace('status: accepted', 'status: superseded'));
  git(target, 'add', path);
  // Working tree: fixed, and deliberately NOT staged. This is the whole test — a hook
  // reading the working tree sees a clean corpus and lets the broken one through.
  writeFileSync(path, adr('0002'));
  execFileSync('node', [join(target, 'scripts', 'build-index.mjs'), target]);

  const result = tryCommit(target, 'stages a broken ADR behind a clean working tree');

  assert.equal(result.ok, false, 'the hook must reject a commit whose staged content is red');
  assert.match(result.output, /R6/, 'and must say which rule the staged content broke');
  assert.equal(git(target, 'log', '--oneline').trim().split('\n').length, 1, 'nothing new landed');
});

test('a stale index is caught when the regenerated one is left unstaged', () => {
  const target = installedRepo();
  writeFileSync(join(target, 'adr', '0003-decision-0003.md'), adr('0003'));
  git(target, 'add', join(target, 'adr', '0003-decision-0003.md'));
  // Regenerated on disk but never staged: the everyday version of the same defect — the
  // commit lands with an index that does not mention 0003.
  execFileSync('node', [join(target, 'scripts', 'build-index.mjs'), target]);

  const result = tryCommit(target, 'adds an ADR without staging the regenerated index');

  assert.equal(result.ok, false, 'the hook must reject a commit carrying a stale INDEX.md');
  assert.match(result.output, /out of date/);
});

test('staging the index too makes the same commit pass', () => {
  const target = installedRepo();
  writeFileSync(join(target, 'adr', '0003-decision-0003.md'), adr('0003'));
  execFileSync('node', [join(target, 'scripts', 'build-index.mjs'), target]);
  git(target, 'add', '-A');

  const result = tryCommit(target, 'adds an ADR and stages the index');

  assert.ok(result.ok, `a correctly staged commit must pass:\n${result.output}`);
  assert.match(git(target, 'show', 'HEAD:adr/INDEX.md'), /0003/, 'the committed index is current');
});

/** An installed repo that ignores its index and has committed the removal (ADR-0036). */
function untrackedIndexRepo() {
  return untrackedIndexRepoFrom(installedRepo());
}

function untrackedIndexRepoFrom(target) {
  writeFileSync(join(target, '.gitignore'), 'adr/INDEX.md\n');
  git(target, 'rm', '-q', '--cached', 'adr/INDEX.md');
  git(target, 'add', '.gitignore');
  const untracked = tryCommit(target, 'stop tracking the index');
  assert.ok(untracked.ok, `a repo must be able to stop tracking its index:\n${untracked.output}`);
  return target;
}

test('a repo that ignores its index can commit a record without it', () => {
  const target = untrackedIndexRepo();
  writeFileSync(join(target, 'adr', '0002-decision-0002.md'), adr('0002'));
  git(target, 'add', '-A');

  const result = tryCommit(target, 'adds a record; the index on disk is stale and untracked');
  assert.ok(result.ok, `an untracked index must not be checked:\n${result.output}`);
});

test('the opt-out holds where .gitattributes keeps .gitignore out of archives', () => {
  // `export-ignore` on .gitignore is common in PHP and package repos, and `git archive` obeys it.
  const target = installedRepo();
  writeFileSync(join(target, '.gitattributes'), '.gitignore export-ignore\n');
  git(target, 'add', '.gitattributes');
  assert.ok(tryCommit(target, 'attributes').ok);
  const untracked = untrackedIndexRepoFrom(target);
  writeFileSync(join(untracked, 'adr', '0002-decision-0002.md'), adr('0002'));
  git(untracked, 'add', '-A');

  const result = tryCommit(untracked, 'adds a record');
  assert.ok(result.ok, `an ignored, untracked index must not be checked:\n${result.output}`);
});

test('an index deleted from the commit but not ignored is still refused', () => {
  const target = installedRepo();
  git(target, 'rm', '-q', '--cached', 'adr/INDEX.md');
  // On disk only: the commit's own .gitignore is what declares the choice (ADR-0018).
  writeFileSync(join(target, '.gitignore'), 'adr/INDEX.md\n');

  const result = tryCommit(target, 'drops the index without declaring it');
  assert.equal(result.ok, false);
  assert.match(result.output, /out of date/);
});

test('an index that is ignored but still tracked is still checked', () => {
  const target = installedRepo();
  writeFileSync(join(target, '.gitignore'), 'adr/INDEX.md\n');
  writeFileSync(join(target, 'adr', '0002-decision-0002.md'), adr('0002'));
  git(target, 'add', '-A');

  const result = tryCommit(target, 'the tracked index no longer matches the corpus');
  assert.equal(result.ok, false);
  assert.match(result.output, /out of date/);
});

test('the hook leaves unstaged work untouched', () => {
  const target = installedRepo();
  const scratch = join(target, 'adr', '0004-decision-0004.md');
  writeFileSync(scratch, adr('0004'));
  execFileSync('node', [join(target, 'scripts', 'build-index.mjs'), target]);
  git(target, 'add', '-A');
  // Uncommitted, unstaged edits to a *different* file, made after staging.
  writeFileSync(join(target, 'LEDGER.md'), '# Ledger\n\nwork in progress, not staged\n');

  const result = tryCommit(target, 'commits with unrelated unstaged work present');

  assert.ok(result.ok, `the commit should pass:\n${result.output}`);
  assert.match(readFileSync(join(target, 'LEDGER.md'), 'utf8'), /work in progress/,
    'a stash-based hook that failed to pop would have eaten this');
  assert.equal(git(target, 'stash', 'list').trim(), '', 'no stash may be left behind');
});

test('the hook refuses a commit that rewrites a committed ADR body', () => {
  const target = installedRepo();
  const path = join(target, 'adr', '0001-decision-0001.md');
  writeFileSync(path, adr('0001').replace('## Consequences', '## What we now claim we decided'));
  git(target, 'add', '-A');

  const result = tryCommit(target, 'rewrites an immutable body');

  assert.equal(result.ok, false, 'immutability must be enforced by the hook, not by memory');
  assert.match(result.output, /IMMUTABLE/);
  assert.match(result.output, /0001-decision-0001\.md/);
});

test('the hook allows an appended amendment to a committed ADR', () => {
  const target = installedRepo();
  const path = join(target, 'adr', '0001-decision-0001.md');
  writeFileSync(path, `${adr('0001')}\n## Amendment — 2026-07-27: narrower than we thought\n\nDetails.\n`);
  git(target, 'add', '-A');

  const result = tryCommit(target, 'amends an ADR by appending');

  assert.ok(result.ok, `an appended amendment is the sanctioned way to change one:\n${result.output}`);
});

test('the hook sees the prose files, not only the corpus', () => {
  // The read-set defect (ADR-0018, ADR-0020): rules 14 and 15 read files the hook never
  // archived, so they reported green on a commit `npm run lint` calls red. Asserted
  // through a real commit, because the whole failure was a disagreement between where the
  // linter ran and what it was handed.
  const target = installedRepo();
  writeFileSync(join(target, 'CLAUDE.md'), '# Conventions\n\nRouting is settled by ADR-0042.\n');
  git(target, 'add', '-A');

  const result = tryCommit(target, 'cites a decision that does not exist');

  assert.equal(result.ok, false, 'a citation the linter rejects must not reach a commit');
  assert.match(result.output, /R14/);
});

test('the hook refuses a commit that leaves a governs glob matching nothing', () => {
  // Through a real commit because the defect this guards is the hook handing the check the
  // wrong tree: the file is deleted in the index and still present on disk, so a check
  // reading the working copy would pass the commit that stops the delivery (ADR-0030).
  const target = installedRepo();
  mkdirSync(join(target, 'src'));
  writeFileSync(join(target, 'src', 'a.ts'), 'x\n');
  writeFileSync(join(target, 'adr', '0001-decision-0001.md'), adr('0001', 'governs: [src/a.ts]\n'));
  git(target, 'add', '-A');
  assert.ok(tryCommit(target, 'governs a live file').ok, 'a live glob must pass');

  git(target, 'rm', '-q', '--cached', 'src/a.ts');
  const result = tryCommit(target, 'untracks the governed file');

  assert.equal(result.ok, false, 'a dead glob must not reach a commit');
  assert.match(result.output, /GOVERNS {2}adr\/0001-decision-0001\.md: governs "src\/a\.ts" matches no tracked file/);
});

test('a commit that drops the vendored checker is refused, not silently unchecked', () => {
  const target = installedRepo();
  git(target, 'rm', '-q', '--cached', 'scripts/lint-docs.mjs');

  const result = tryCommit(target, 'removes the linter from the tree');

  assert.equal(result.ok, false, 'no checker in the commit must fail loud, never fall back');
  assert.match(result.output, /not in the commit/);
  assert.ok(existsSync(join(target, 'scripts', 'lint-docs.mjs')), 'the working copy is untouched');
});

// --- the repo's own local check (ADR-0034) ------------------------------------

const LOCAL_CHECK = join('scripts', 'pre-commit-local.sh');

test("a repo's committed local check that fails blocks the commit, even when the working copy passes", () => {
  // The regression: before ADR-0034 the hook never ran a repo check, so a repo that needed
  // one edited the vendored hook and every `--update` deleted it (esp32-wifi-sapper, 0.6.0).
  // The working copy is rewritten to pass after staging, so this also pins that the
  // committed copy runs (ADR-0018).
  const target = installedRepo();
  writeFileSync(join(target, LOCAL_CHECK), 'echo "local: refusing this commit" >&2\nexit 1\n');
  git(target, 'add', LOCAL_CHECK);
  writeFileSync(join(target, LOCAL_CHECK), 'exit 0\n');

  const result = tryCommit(target, 'adds a failing local check');

  assert.equal(result.ok, false, 'a failing local check must block the commit');
  assert.match(result.output, /local: refusing this commit/);
});

test('a local check on disk but not in the commit does not run', () => {
  const target = installedRepo();
  writeFileSync(join(target, LOCAL_CHECK), 'exit 1\n');
  writeFileSync(join(target, 'notes.txt'), 'x\n');
  git(target, 'add', 'notes.txt');

  const result = tryCommit(target, 'commits without the local check');

  assert.ok(result.ok, `an unstaged local check is not part of the commit:\n${result.output}`);
});

test('a committed local check that is a symlink out of the extraction is refused, not skipped', () => {
  // Found by the adversarial pass on ADR-0034: the extraction holds scripts/ only, so a
  // symlink to ../tools/check.sh dangles there, `[ -f ]` read false, and the hook passed the
  // commit with no word, which is the silent skip ADR-0034 placed the file to avoid.
  const target = installedRepo();
  mkdirSync(join(target, 'tools'));
  writeFileSync(join(target, 'tools', 'check.sh'), 'exit 1\n');
  symlinkSync(join('..', 'tools', 'check.sh'), join(target, LOCAL_CHECK));
  git(target, 'add', '-A');

  const result = tryCommit(target, 'adds a local check through a symlink');

  assert.equal(result.ok, false, 'a local check the hook cannot run must fail loud');
});

test('the local check is handed the commit tree and the extracted read scope', () => {
  // The interface ADR-0034 fixes: $1 is the tree to grade, $2 holds the committed copies of
  // scripts/. Staged content carries the forbidden token and the working copy does not, so
  // a check reading the working tree would pass a commit that must be refused.
  const target = installedRepo();
  writeFileSync(join(target, LOCAL_CHECK), [
    '[ -f "$2/scripts/lint-docs.mjs" ] || { echo "local: no extraction in \\$2" >&2; exit 1; }',
    'if git show "$1:notes.txt" | grep -q FORBIDDEN; then echo "local: forbidden token" >&2; exit 1; fi',
    '',
  ].join('\n'));
  writeFileSync(join(target, 'notes.txt'), 'FORBIDDEN\n');
  git(target, 'add', '-A');
  writeFileSync(join(target, 'notes.txt'), 'clean\n');

  const refused = tryCommit(target, 'stages a forbidden token');
  assert.equal(refused.ok, false, 'the staged token must be caught');
  assert.match(refused.output, /local: forbidden token/);

  git(target, 'add', 'notes.txt');
  const accepted = tryCommit(target, 'stages the clean copy');
  assert.ok(accepted.ok, `the clean commit must pass:\n${accepted.output}`);
});

/** An installed repo using the `pre-commit` framework, so the doc checks are the composed
 *  block rather than a symlink (ADR-0008). The framework itself is not installed: these
 *  tests run the block's entries directly, which is what it does with them. */
function composedRepo() {
  const root = mkdtempSync(join(tmpdir(), 'composed-'));
  const target = join(root, 'repo');
  mkdirSync(join(target, 'adr'), { recursive: true });
  git(target, 'init', '--quiet');
  git(target, 'config', 'user.email', 'test@example.com');
  git(target, 'config', 'user.name', 'test');
  writeFileSync(join(target, 'adr', '0001-decision-0001.md'), adr('0001'));
  writeFileSync(join(target, '.pre-commit-config.yaml'), 'repos: []\n');

  initMethod({ target, toolkit: TOOLKIT, apply: true });
  git(target, 'add', '-A');
  git(target, 'commit', '-q', '--no-verify', '-m', 'base');

  process.on('exit', () => rmSync(root, { recursive: true, force: true }));
  return target;
}

/** Runs every `entry:` of the composed block from the repo root, with no filenames — the
 *  block sets `pass_filenames: false` and `language: system`, so that is exactly how the
 *  framework calls them. Its stash is not reproduced, and does not need to be: it sets
 *  aside unstaged edits to tracked files, and the case below is an untracked one. */
function runComposedEntries(target) {
  const config = readFileSync(join(target, '.pre-commit-config.yaml'), 'utf8');
  const entries = [...config.matchAll(/^\s+entry: (.+)$/gm)].map((match) => match[1]);
  assert.ok(entries.length > 0, 'the composed block declares no entry to run');
  try {
    for (const entry of entries) execFileSync('sh', ['-c', entry], { cwd: target, encoding: 'utf8', stdio: 'pipe' });
    return { ok: true, output: '' };
  } catch (err) {
    return { ok: false, output: `${err.stdout ?? ''}${err.stderr ?? ''}` };
  }
}

test('the composed checks refuse an index listing a record left untracked', () => {
  // ADR-0029: the framework's stash leaves untracked files on disk, so entries reading the
  // working tree saw 0002 and passed a commit whose tree lists a record it does not contain.
  const target = composedRepo();
  writeFileSync(join(target, 'adr', '0002-decision-0002.md'), adr('0002'));
  execFileSync('node', [join(target, 'scripts', 'build-index.mjs'), target]);
  git(target, 'add', 'adr/INDEX.md');

  const result = runComposedEntries(target);

  assert.equal(result.ok, false, 'the commit would land an index naming a record not in it');
  assert.match(result.output, /out of date/);
});

test('the composed checks pass the same commit once the record is staged', () => {
  const target = composedRepo();
  writeFileSync(join(target, 'adr', '0002-decision-0002.md'), adr('0002'));
  execFileSync('node', [join(target, 'scripts', 'build-index.mjs'), target]);
  git(target, 'add', '-A');

  const result = runComposedEntries(target);

  assert.ok(result.ok, `a correctly staged commit must pass:\n${result.output}`);
});
