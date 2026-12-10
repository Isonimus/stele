// Behaviour fixtures for the dead-glob check (ADR-0030 decision 4). Run: node --test
//
// Real commits in throwaway repos, like the immutability fixtures: the property under
// test is a relationship between a record's globs and the names in a git tree, and the
// whole point of the check is that it reads that tree and never the working copy.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';

import { checkGoverns } from '../scripts/check-governs.mjs';

const adr = (id, { status = 'accepted', governs = 'governs: [src/a.ts]' } = {}) => `---
id: '${id}'
title: "Decision ${id}"
type: architecture
status: ${status}
date: 2026-12-10
supersedes: []
superseded_by: []
${governs}
---

# ADR-${id}

## Context
`;

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' });

/** A repo holding `files` (path → content), all committed. Removed on exit. */
function repo(files) {
  const root = mkdtempSync(join(tmpdir(), 'check-governs-'));
  git(root, 'init', '--quiet');
  git(root, 'config', 'user.email', 'test@example.com');
  git(root, 'config', 'user.name', 'test');
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '--no-verify', '-m', 'base');
  process.on('exit', () => rmSync(root, { recursive: true, force: true }));
  return root;
}

test('run from a subdirectory, the check still sees the whole tree', () => {
  // `git ls-tree` lists names relative to cwd unless told otherwise, so from `scripts/` it
  // found no records and passed a dead glob in silence. Found by the adversarial pass.
  const root = repo({ 'adr/0001-a.md': adr('0001', { governs: 'governs: [gone.ts]' }), 'scripts/x.mjs': 'x' });
  assert.equal(checkGoverns('HEAD', join(root, 'scripts')).length, 1);
});

test('a glob that matches a tracked file passes', () => {
  const root = repo({ 'adr/0001-a.md': adr('0001'), 'src/a.ts': 'x' });
  assert.deepEqual(checkGoverns('HEAD', root), []);
});

test('a glob the matcher accepts is never filtered away before it is asked', () => {
  // The candidate filter narrows by the glob's literal directory prefix. `src//a.ts`
  // matches `src/a.ts` in Node's matcher, and an unnormalised prefix of `src//` would have
  // reported this live glob as dead.
  const root = repo({ 'adr/0001-a.md': adr('0001', { governs: 'governs: [src//a.ts, src/*/b.ts]' }),
    'src/a.ts': 'x', 'src/m/b.ts': 'x' });
  assert.deepEqual(checkGoverns('HEAD', root), []);
});

test('a dead glob in an accepted decision fails, naming the record and the glob', () => {
  const root = repo({ 'adr/0001-a.md': adr('0001', { governs: 'governs: [src/a.ts, src/gone/**]' }), 'src/a.ts': 'x' });
  const problems = checkGoverns('HEAD', root);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /adr\/0001-a\.md/);
  assert.match(problems[0], /"src\/gone\/\*\*" matches no tracked file/);
});

test('an amended decision is in force, so its dead glob fails too', () => {
  const root = repo({ 'adr/0001-a.md': adr('0001', { status: 'amended' }) });
  assert.equal(checkGoverns('HEAD', root).length, 1);
});

test('the same dead glob in a superseded decision passes', () => {
  // A superseded decision no longer governs, so its globs may rot (ADR-0030 decision 4):
  // failing it would demand maintenance of a record whose only job now is history.
  const root = repo({ 'adr/0001-a.md': adr('0001', { status: 'superseded' }) });
  assert.deepEqual(checkGoverns('HEAD', root), []);
});

test('a file present on disk but untracked does not keep a glob alive', () => {
  // No working-tree mode, so no run can disagree with the hook (ADR-0030 decision 4).
  const root = repo({ 'adr/0001-a.md': adr('0001') });
  writeFileSync(join(root, 'src.ts'), 'x');
  mkdirSync(join(root, 'src'));
  writeFileSync(join(root, 'src', 'a.ts'), 'x');
  assert.equal(checkGoverns('HEAD', root).length, 1);
});

test('the check reads the tree it is given, not the newest commit', () => {
  // The hook passes the tree it wrote from the index. A file staged for deletion must
  // already read as gone there, while HEAD still holds it.
  const root = repo({ 'adr/0001-a.md': adr('0001'), 'src/a.ts': 'x' });
  git(root, 'rm', '-q', 'src/a.ts');
  const tree = git(root, 'write-tree').trim();
  assert.equal(checkGoverns(tree, root).length, 1);
  assert.deepEqual(checkGoverns('HEAD', root), []);
});

test('a record with no governs, or a malformed entry, is not this check’s concern', () => {
  // R16 owns the shape; reporting a malformed entry here as well would name one fault twice.
  const root = repo({
    'adr/0001-a.md': adr('0001', { governs: '' }),
    'adr/0002-b.md': adr('0002', { governs: 'governs: [../out]' }),
  });
  assert.deepEqual(checkGoverns('HEAD', root), []);
});
