// A corpus filed in subfolders (ADR-0035). Run: node --test
//
// Built in os.tmpdir() rather than under fixtures/, because two of the states under test are
// ones git does not carry: an unreadable directory and a link whose target is missing.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';

import { governingDecisions, lint, loadDocs } from '../scripts/lint-docs.mjs';
import { renderIndex } from '../scripts/build-index.mjs';

const RUNNING_AS_ROOT = process.getuid?.() === 0;

const record = (id, { date = '2026-01-01', governs = '[]' } = {}) => `---
id: '${id}'
title: "Decision ${id}"
type: architecture
status: accepted
date: ${date}
supersedes: []
superseded_by: []
governs: ${governs}
---

# Decision ${id}
`;

/** A corpus holding `files`, a map of root-relative path to text. Removed on exit. */
function corpus(files) {
  const root = mkdtempSync(join(tmpdir(), 'nested-corpus-'));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  process.on('exit', () => rmSync(root, { recursive: true, force: true }));
  return root;
}

const errors = (root) => lint(root).findings.filter((f) => f.severity === 'error');

test('a record in a subfolder is loaded as an ADR, whatever folder it is filed in', () => {
  const root = corpus({
    'adr/0001-root.md': record('0001'),
    'adr/backend/0002-nested.md': record('0002'),
    'adr/backend/bus/0003-deeper.md': record('0003'),
  });

  assert.deepEqual(loadDocs(root).map((d) => [d.file, d.kind]), [
    ['0001-root.md', 'adr'], ['0002-nested.md', 'adr'], ['0003-deeper.md', 'adr'],
  ]);
});

test('the rules, the citations, the index and the governs lookup all reach a nested record', () => {
  const root = corpus({
    'adr/0001-root.md': record('0001'),
    'adr/backend/0002-nested.md': record('0002', { governs: '[src/a.ts]' }),
    'adr/frontend/0003-bad-date.md': record('0003', { date: 'yesterday' }),
    'LEDGER.md': '# Ledger\n\n## Open\n\n- [bug] something (ADR-0002)\n',
  });

  const found = errors(root);
  assert.equal(found.length, 1, 'only the bad date is wrong; the ledger citation resolves');
  assert.match(found[0].message, /^R1 date "yesterday"/);
  assert.match(renderIndex(loadDocs(root)), /\| 0002 \|/);
  assert.deepEqual(governingDecisions(root, 'src/a.ts').map((d) => d.id), ['0002']);
});

test('R2 catches one id claimed in two folders, naming the later path as the duplicate', () => {
  const root = corpus({
    'adr/api/0001-x.md': record('0001'),
    'adr/Legacy/0001-y.md': record('0001'),
  });

  // Code-unit order puts `Legacy` before `api`; a locale sort would swap the blame.
  const [duplicate, ...rest] = errors(root);
  assert.equal(rest.length, 0);
  assert.match(duplicate.message, /^R2 /);
  assert.equal(relative(root, duplicate.path), join('adr', 'api', '0001-x.md'));
});

test('R17 names an unreadable folder and still checks the other records', { skip: RUNNING_AS_ROOT && 'root can read a chmod 000 folder' }, () => {
  const root = corpus({
    'adr/0001-bad-date.md': record('0001', { date: 'yesterday' }),
    'adr/secret/0002-unseen.md': record('0002'),
  });
  const secret = join(root, 'adr', 'secret');
  chmodSync(secret, 0o000);
  try {
    const found = errors(root);
    assert.deepEqual(found.map((f) => f.message.match(/^R\d+/)[0]).sort(), ['R1', 'R17']);
    assert.equal(found.find((f) => f.message.startsWith('R17')).path, secret);
  } finally {
    chmodSync(secret, 0o755);
  }
});

test('R17 refuses a link to a folder, resolving or not, and a linked record still loads', () => {
  const root = corpus({
    'adr/0001-root.md': record('0001'),
    'elsewhere/0002-linked-folder.md': record('0002'),
    'elsewhere/0003-linked-record.md': record('0003'),
  });
  symlinkSync('../elsewhere', join(root, 'adr', 'linked'));
  symlinkSync('../not-extracted', join(root, 'adr', 'dangling'));
  symlinkSync('../elsewhere/0003-linked-record.md', join(root, 'adr', '0003-linked-record.md'));

  assert.deepEqual(errors(root).map((f) => [relative(root, f.path), f.message.slice(0, 3)]), [
    [join('adr', 'dangling'), 'R17'], [join('adr', 'linked'), 'R17'],
  ]);
  assert.deepEqual(loadDocs(root).filter((d) => d.ok).map((d) => d.data.id), ['0001', '0003']);
});

test('a dangling hidden link, such as an editor lock file, is not a finding', () => {
  // Emacs writes `.#<file>` as a link to `user@host.pid`, which never resolves. A name starting
  // with a dot cannot be a record, while a dangling link with any other name may be a linked
  // folder seen from inside the hook, so only the first is passed over.
  const root = corpus({ 'adr/0001-root.md': record('0001') });
  symlinkSync('user@host.1234', join(root, 'adr', '.#0001-root.md'));

  assert.deepEqual(errors(root), []);
});
