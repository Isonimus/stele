// Regression tests for the `governs:` field (ADR-0030): its shape rule (R16) and the one
// exported query that answers "which in-force decisions govern this path". Run: node --test
//
// Each corpus is a scratch directory rather than a checked-in fixture because every case
// differs in one frontmatter line, and a fixture per line would hide that line among
// thirty copies of the same boilerplate.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { governingDecisions, lint, ungovernedDecisions } from '../scripts/lint-docs.mjs';

const LINTER = join(dirname(dirname(fileURLToPath(import.meta.url))), 'scripts', 'lint-docs.mjs');

/** One record's text. `governs` is spliced in verbatim, so a case can write the exact
 *  frontmatter line it is about, inline or block form. */
const record = ({ id, status = 'accepted', type = 'architecture', governs = '' }) =>
  `---\nid: '${id}'\ntitle: "Decision ${id}"\ntype: ${type}\nstatus: ${status}\n`
  + `date: 2026-12-10\nsupersedes: []\nsuperseded_by: []\n${governs}---\n\n`
  + (type === 'slice'
    ? '## Definition of Done\n\n- **Given** a\n- **When** b\n- **Then** c\n\n## Verification\n\nx.\n'
    : '## Context\n\nx.\n');

/** A scratch repo holding `records`, each `{ file, ...record fields }`. Slices go under
 *  slices/, everything else under adr/. */
function corpus(records) {
  const root = mkdtempSync(join(tmpdir(), 'governs-'));
  mkdirSync(join(root, 'adr'));
  mkdirSync(join(root, 'slices'));
  for (const r of records) {
    writeFileSync(join(root, r.type === 'slice' ? 'slices' : 'adr', r.file), record(r));
  }
  return root;
}

/** R16 messages for a one-record corpus. Only R16 is asserted, so a case that happens to
 *  trip another rule cannot pass or fail this file for the wrong reason. */
function r16(governs, fields = {}) {
  const root = corpus([{ file: '0001-a.md', id: '0001', governs, ...fields }]);
  return lint(root).findings.filter((f) => f.message.startsWith('R16')).map((f) => f.message);
}

// --- R16: the shape rule ------------------------------------------------------

test('R16 passes a well-formed governs list, inline and block', () => {
  assert.deepEqual(r16('governs: [src/a.ts, src/b/**]\n'), []);
  assert.deepEqual(r16('governs:\n  - src/a.ts\n  - .claude/hooks/*.mjs\n'), []);
});

test('R16 passes a record with no governs at all, because the field is optional', () => {
  // An ungoverned decision is reported by /audit and never failed (ADR-0030 decision 1);
  // failing it here would make backfill all-or-nothing.
  assert.deepEqual(r16(''), []);
});

test('R16 fails a glob that climbs out of the root and passes its sibling', () => {
  // The first Definition of Done scenario: `src/a.ts` passes from the frontmatter alone,
  // since no src/ exists in this corpus and the rule must not look for one.
  const messages = r16('governs: [src/a.ts, ../out]\n');
  assert.equal(messages.length, 1);
  assert.match(messages[0], /"\.\.\/out" climbs out of the repo root/);
});

test('R16 sees a climb that only appears after normalising', () => {
  // `src/../../x` starts innocently and still names a path above the root, so a
  // startsWith('..') test on the raw entry would pass it.
  assert.equal(r16('governs: [src/../../x]\n').length, 1);
});

test('R16 fails an absolute glob', () => {
  assert.match(r16('governs: [/etc/passwd]\n')[0], /is absolute/);
});

test('R16 fails brace alternation, which the inline-list parser splits on its comma', () => {
  // `[src/{a,b}/**]` arrives as `src/{a` and `b}/**`: two broken globs, both reported.
  const messages = r16('governs: [src/{a,b}/**]\n');
  assert.equal(messages.length, 2);
  assert.match(messages[0], /brace/);
});

test('R16 fails a comma inside a block item, which the inline form would have split', () => {
  assert.equal(r16('governs:\n  - src/a,b.ts\n').length, 1);
});

test('R16 fails a non-string entry and an empty one', () => {
  // A block item written as an inline list parses to an array, not a glob.
  assert.match(r16('governs:\n  - [src/a.ts]\n')[0], /not a non-empty string/);
  assert.match(r16("governs: [src/a.ts, '']\n")[0], /not a non-empty string/);
});

test('R16 fails a scalar where a list belongs', () => {
  assert.match(r16('governs: src/a.ts\n')[0], /must be a list/);
});

test('R16 fails governs on a slice, which records what shipped rather than what later work obeys', () => {
  assert.match(r16('governs: [src/a.ts]\n', { type: 'slice' })[0], /slice/);
});

// --- the governing-decisions query ---------------------------------------------

test('the query returns the in-force decisions whose globs match, with id, title and path', () => {
  const root = corpus([
    { file: '0001-a.md', id: '0001', governs: 'governs: [src/**]\n' },
    { file: '0002-b.md', id: '0002', governs: 'governs: [lib/*.ts]\n' },
    { file: '0003-c.md', id: '0003', status: 'amended', governs: 'governs: [src/a.ts]\n' },
  ]);
  assert.deepEqual(governingDecisions(root, 'src/a.ts'), [
    { id: '0001', title: 'Decision 0001', path: 'adr/0001-a.md' },
    { id: '0003', title: 'Decision 0003', path: 'adr/0003-c.md' },
  ]);
});

test('the query skips a decision that no longer governs', () => {
  // Superseded and proposed decisions are not in force (ADR-0030 decision 4): delivering a
  // superseded one would hand the model the reasoning its successor exists to correct.
  const root = corpus([
    { file: '0001-a.md', id: '0001', status: 'superseded', governs: 'governs: [src/**]\n' },
    { file: '0002-b.md', id: '0002', status: 'proposed', governs: 'governs: [src/**]\n' },
  ]);
  assert.deepEqual(governingDecisions(root, 'src/a.ts'), []);
});

test('the query ignores malformed entries rather than throwing on them', () => {
  // R16 already fails the commit on these; the hook must still answer for the well-formed
  // entry beside them instead of crashing on the first edit.
  const root = corpus([
    { file: '0001-a.md', id: '0001', governs: 'governs:\n  - [src/a.ts]\n  - /abs\n  - src/a.ts\n' },
  ]);
  assert.deepEqual(governingDecisions(root, 'src/a.ts').map((d) => d.id), ['0001']);
});

test('the query does not match a glob against a path it only prefixes', () => {
  // `src/*.ts` is one level; matching `src/b/a.ts` would deliver a decision to files it
  // never named.
  const root = corpus([{ file: '0001-a.md', id: '0001', governs: 'governs: [src/*.ts]\n' }]);
  assert.deepEqual(governingDecisions(root, 'src/b/a.ts'), []);
});

test('--governing prints the query for a path, which is the command a capped deny names', () => {
  // A deny past its byte cap tells the model to run this; if it printed nothing, the cut
  // decisions would be named by a count and reachable by nothing.
  const root = corpus([{ file: '0001-a.md', id: '0001', governs: 'governs: [src/**]\n' }]);
  const run = (path) => execFileSync('node', [LINTER, '--governing', path], { cwd: root, encoding: 'utf8' });
  assert.equal(run('src/a.ts'), 'ADR-0001 "Decision 0001" (adr/0001-a.md)\n');
  assert.equal(run('lib/a.ts'), 'no in-force decision governs lib/a.ts\n');
  assert.equal(run('./src/a.ts'), 'ADR-0001 "Decision 0001" (adr/0001-a.md)\n', 'a non-canonical spelling is the same path');
});

// --- the ungoverned report (/audit) ---------------------------------------------

test('the ungoverned report lists in-force decisions with no governs field, and nothing else', () => {
  // An explicit `governs: []` is the author saying the decision governs no file, so only an
  // absent field is a decision nobody has scoped yet. Superseded and proposed records are
  // out of force and slices may not carry the field (R16), so none of them is a gap.
  const root = corpus([
    { file: '0001-a.md', id: '0001' },
    { file: '0002-b.md', id: '0002', status: 'amended' },
    { file: '0003-c.md', id: '0003', governs: 'governs: [src/**]\n' },
    { file: '0004-d.md', id: '0004', governs: 'governs: []\n' },
    { file: '0005-e.md', id: '0005', status: 'superseded' },
    { file: '0006-f.md', id: '0006', status: 'proposed' },
    { file: '0007-g.md', id: '0007', type: 'slice' },
  ]);
  assert.deepEqual(ungovernedDecisions(root), [
    { id: '0001', title: 'Decision 0001', path: 'adr/0001-a.md' },
    { id: '0002', title: 'Decision 0002', path: 'adr/0002-b.md' },
  ]);
});

test('--ungoverned prints the report and exits 0, because a gap is reported, never failed', () => {
  // ADR-0030 decision 1: failing it would make backfill all-or-nothing on a legacy corpus.
  const root = corpus([
    { file: '0001-a.md', id: '0001' },
    { file: '0002-b.md', id: '0002', governs: 'governs: [src/**]\n' },
  ]);
  const run = () => execFileSync('node', [LINTER, '--ungoverned'], { cwd: root, encoding: 'utf8' });
  assert.equal(run(), 'ADR-0001 "Decision 0001" (adr/0001-a.md)\n1 of 2 in-force decision(s) carry no governs\n');
  writeFileSync(join(root, 'adr', '0001-a.md'), record({ id: '0001', governs: 'governs: []\n' }));
  assert.equal(run(), 'every in-force decision carries governs (2 of 2)\n');
});
