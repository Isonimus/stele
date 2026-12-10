// Behaviour fixtures for the governs seed (ADR-0030 decision 3). Run: node --test
//
// Real commits in throwaway repos: the seed is a reading of git's record of what changed
// alongside a decision, so a fixture without git would test a stand-in for the one input
// that matters.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';

import { seedCommitted, seedStaged } from '../scripts/seed-governs.mjs';
import { parseFrontmatter } from '../scripts/lint-docs.mjs';

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' });
const SEED_SCRIPT = join(import.meta.dirname, '..', 'scripts', 'seed-governs.mjs');

function write(root, files) {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
}

/** An empty repo. Removed on exit. */
function repo() {
  const root = mkdtempSync(join(tmpdir(), 'seed-governs-'));
  git(root, 'init', '--quiet');
  git(root, 'config', 'user.email', 'test@example.com');
  git(root, 'config', 'user.name', 'test');
  process.on('exit', () => rmSync(root, { recursive: true, force: true }));
  return root;
}

function commit(root, files, message = 'change') {
  write(root, files);
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '--no-verify', '-m', message);
}

const omittedReasons = ({ omitted }) => Object.fromEntries(omitted.map(({ path, reason }) => [path, reason]));

test('the staged seed is the staged code, without the method documents', () => {
  const root = repo();
  commit(root, { 'README.md': 'x' }, 'base');
  write(root, {
    'adr/0001-a.md': 'record', 'adr/INDEX.md': 'index', 'slices/0001-s.md': 'slice',
    'LEDGER.md': 'ledger', 'src/b.ts': 'b', 'src/a.ts': 'a', '.claude/hooks/h.mjs': 'h',
  });
  git(root, 'add', '-A');
  const seed = seedStaged(root);
  assert.deepEqual(seed.governs, ['.claude/hooks/h.mjs', 'src/a.ts', 'src/b.ts']);
  assert.deepEqual(omittedReasons(seed), {
    'LEDGER.md': 'a method document', 'adr/0001-a.md': 'a method document',
    'adr/INDEX.md': 'a method document', 'slices/0001-s.md': 'a method document',
  });
});

test('an unstaged change is not part of the decision being committed', () => {
  const root = repo();
  commit(root, { 'src/a.ts': 'a' }, 'base');
  write(root, { 'src/a.ts': 'edited', 'src/new.ts': 'n' });
  assert.deepEqual(seedStaged(root).governs, []);
});

test('a staged deletion seeds nothing: its glob would be dead on arrival', () => {
  const root = repo();
  commit(root, { 'src/gone.ts': 'g', 'src/kept.ts': 'k' }, 'base');
  git(root, 'rm', '-q', 'src/gone.ts');
  write(root, { 'src/kept.ts': 'edited' });
  git(root, 'add', '-A');
  assert.deepEqual(seedStaged(root).governs, ['src/kept.ts']);
});

test('a rename seeds the new name only', () => {
  const root = repo();
  commit(root, { 'src/old.ts': 'same content, long enough to be detected as a rename\n' }, 'base');
  git(root, 'mv', 'src/old.ts', 'src/new.ts');
  assert.deepEqual(seedStaged(root).governs, ['src/new.ts']);
});

test('a binary file and a name holding glob characters are omitted, each with its reason', () => {
  const root = repo();
  commit(root, { 'README.md': 'x' }, 'base');
  write(root, { 'logo.png': Buffer.from([0x89, 0x50, 0x00, 0x00, 0xff]), 'src/[id].ts': 'r', 'src/a,b.ts': 'c' });
  git(root, 'add', '-A');
  const seed = seedStaged(root);
  assert.deepEqual(seed.governs, []);
  assert.deepEqual(omittedReasons(seed), {
    'logo.png': 'binary', 'src/[id].ts': 'holds glob characters', 'src/a,b.ts': 'holds glob characters',
  });
});

test('backfill reads the commit that added the record, not later ones', () => {
  const root = repo();
  commit(root, { 'README.md': 'x' }, 'base');
  commit(root, { 'adr/0001-a.md': 'record', 'src/a.ts': 'a', 'src/b.ts': 'b' }, 'decide');
  commit(root, { 'adr/0001-a.md': 'record, status flipped', 'src/later.ts': 'l' }, 'later');
  assert.deepEqual(seedCommitted('adr/0001-a.md', root).governs, ['src/a.ts', 'src/b.ts']);
});

test('backfill of a record deleted and re-added reads the first commit, which decided', () => {
  const root = repo();
  commit(root, { 'adr/0001-a.md': 'record', 'src/a.ts': 'a' }, 'decide');
  git(root, 'rm', '-q', 'adr/0001-a.md');
  git(root, 'commit', '-q', '--no-verify', '-m', 'lose it');
  commit(root, { 'adr/0001-a.md': 'record', 'src/b.ts': 'b' }, 'restore');
  assert.deepEqual(seedCommitted('adr/0001-a.md', root).governs, ['src/a.ts']);
});

test('backfill from a subdirectory reads the same commit and keeps root-relative paths', () => {
  // HEAD's names were listed relative to cwd, so every seeded path looked "no longer tracked".
  const root = repo();
  commit(root, { 'adr/0001-a.md': 'record', 'src/a.ts': 'a' }, 'decide');
  assert.deepEqual(seedCommitted('adr/0001-a.md', join(root, 'src')).governs, ['src/a.ts']);
});

test('backfill works when the record arrived in the root commit', () => {
  const root = repo();
  commit(root, { 'adr/0001-a.md': 'record', 'src/a.ts': 'a' }, 'root');
  assert.deepEqual(seedCommitted('adr/0001-a.md', root).governs, ['src/a.ts']);
});

test('backfill omits a file the deciding commit touched that is gone now', () => {
  const root = repo();
  commit(root, { 'README.md': 'x' }, 'base');
  commit(root, { 'adr/0001-a.md': 'record', 'src/a.ts': 'a', 'src/gone.ts': 'g' }, 'decide');
  git(root, 'rm', '-q', 'src/gone.ts');
  git(root, 'commit', '-q', '--no-verify', '-m', 'delete');
  const seed = seedCommitted('adr/0001-a.md', root);
  assert.deepEqual(seed.governs, ['src/a.ts']);
  assert.deepEqual(omittedReasons(seed), { 'adr/0001-a.md': 'a method document', 'src/gone.ts': 'no longer tracked' });
});

test('backfill of a path no commit added fails loud instead of seeding nothing', () => {
  const root = repo();
  commit(root, { 'README.md': 'x' }, 'base');
  assert.throws(() => seedCommitted('adr/0009-missing.md', root), /no commit adds adr\/0009-missing\.md/);
});

test('the CLI prints a block the frontmatter parser reads back, quoting what YAML would not', () => {
  const root = repo();
  commit(root, { 'README.md': 'x' }, 'base');
  write(root, { 'src/a.ts': 'a', 'docs/my notes.md': 'n', 'adr/0001-a.md': 'r' });
  git(root, 'add', '-A');
  const run = (args) => execFileSync(process.execPath, [SEED_SCRIPT, ...args], { cwd: root, encoding: 'utf8', stdio: 'pipe' });
  const block = run(['--staged']);
  assert.equal(block, 'governs:\n  - "docs/my notes.md"\n  - src/a.ts\n');
  assert.deepEqual(parseFrontmatter(`---\n${block}---\n`).data.governs, ['docs/my notes.md', 'src/a.ts']);
  git(root, 'reset', '-q');
  assert.equal(run(['--staged']), 'governs: []\n');
});
