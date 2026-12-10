// Regression tests for the Claude Code lifecycle hooks (ADR-0027). Run: node --test
//
// These cover the layer's two jobs and, more importantly, the boundary around them: the
// fast path must stay silent wherever its verdict would not be about the edit that just
// happened, and the digest must stay inside a stated budget it pays again on every
// resume. Neither hook enforces anything — the git hook and CI do (ADR-0003) — so what
// is worth pinning is exactly when they speak.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { evaluate } from '../.claude/hooks/post-tool-lint.mjs';
import { DIGEST_BUDGET_BYTES, buildDigest, openLedgerItems } from '../.claude/hooks/session-digest.mjs';
import {
  REASON_CAP_BYTES, denyReason, evaluate as governsHook,
} from '../.claude/hooks/pre-edit-governs.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name) => join(here, 'fixtures', name);

/** A `PostToolUse` payload of the shape the client actually sends — the absolute
 *  `tool_input.file_path` was captured from a live hook on 2026-09-09, and the scope gate
 *  depends on it being absolute. */
/** A minimal architecture document, optionally missing its `status` — which is the
 *  cheapest way to give a scratch corpus a known number of errors. */
const doc = (id, status) => `---\nid: '${id}'\ntitle: "Doc ${id}"\ntype: architecture\n`
  + (status ? `status: ${status}\n` : '')
  + 'date: 2026-07-20\nsupersedes: []\nsuperseded_by: []\n---\n\n## Context\n\nx.\n';

const write = (root, absoluteFilePath) => ({
  cwd: root,
  hook_event_name: 'PostToolUse',
  tool_name: 'Write',
  tool_input: { file_path: absoluteFilePath },
});

// --- the fast path ----------------------------------------------------------

test('an edit inside the checked scope reports the corpus errors and blocks', () => {
  const root = fixture('r1-missing-field');
  const { exitCode, stderr } = evaluate({ payload: write(root, join(root, 'adr/0001-alpha.md')), root });

  // Exit 2 specifically: it is the only code whose stderr reaches the model. Exit 1 shows
  // the operator a failed hook and tells the model nothing (ADR-0027).
  assert.equal(exitCode, 2);
  assert.match(stderr, /R1 missing required field "status"/);
  // The path is named relative to the repo, not absolutely: a tmpdir prefix is noise, and
  // hardcoded absolute paths are forbidden even in output.
  assert.match(stderr, /adr\/0001-alpha\.md/);
  assert.doesNotMatch(stderr, new RegExp(root));
});

test('the same red corpus is silent when the edit lands outside the checked scope', () => {
  // The gate is the whole reason this is a fast path and not a nag: `src/` is outside
  // READ_SCOPE, so this edit cannot have changed the linter's verdict, and reporting the
  // standing errors would blame them on a change that did not cause them (ADR-0021).
  const root = fixture('r1-missing-field');
  assert.deepEqual(evaluate({ payload: write(root, join(root, 'src/thing.ts')), root }),
    { exitCode: 0, stderr: '' });
});

test('an edit outside the repo entirely is silent', () => {
  // Observed in the 2026-09-09 probe: the model wrote to its own scratchpad while the
  // hook ran in the project directory. Without this the hook lints on every such write.
  const root = fixture('r1-missing-field');
  assert.deepEqual(evaluate({ payload: write(root, join(tmpdir(), 'elsewhere/note.md')), root }),
    { exitCode: 0, stderr: '' });
});

test('a clean corpus says nothing', () => {
  const root = fixture('clean');
  assert.deepEqual(evaluate({ payload: write(root, join(root, 'adr/0001-alpha.md')), root }),
    { exitCode: 0, stderr: '' });
});

test('warnings alone never block', () => {
  // Warnings do not fail the git hook (ADR-0003), and the only channel that reaches the
  // model is a blocking exit — so surfacing one here would silently promote it to an
  // error, which is a rule change made by a hook instead of by a decision.
  const root = fixture('r9-prose-ref');
  assert.deepEqual(evaluate({ payload: write(root, join(root, 'adr/0001-alpha.md')), root }),
    { exitCode: 0, stderr: '' });
});

test('a payload with no usable file path lints rather than skipping', () => {
  // Fail-safe toward checking. A tool matched the pattern, so an edit happened; a
  // relative or absent path is relative to nothing we can name, and skipping on "cannot
  // prove it was irrelevant" is how a check becomes decorative.
  const root = fixture('r1-missing-field');
  for (const toolInput of [{}, { file_path: 'adr/0001-alpha.md' }]) {
    const { exitCode } = evaluate({ payload: { tool_name: 'Write', tool_input: toolInput }, root });
    assert.equal(exitCode, 2);
  }
});

test('the error the edit introduced is reported even on a corpus deep in others', () => {
  // `lint()` reports in corpus order, so on a corpus carrying more standing errors than the
  // cap, the edit's own error is exactly the one cut — which defeats the point of running
  // here at all rather than at commit time. Found by an adversarial pass (ADR-0017).
  const root = mkdtempSync(join(tmpdir(), 'hook-rank-'));
  mkdirSync(join(root, 'adr'));
  for (let n = 1; n <= 12; n += 1) {
    const id = String(n).padStart(4, '0');
    writeFileSync(join(root, 'adr', `${id}-existing.md`), doc(id, null));
  }
  writeFileSync(join(root, 'adr', '0013-edited.md'), doc('0013', 'bogus-status'));

  const { exitCode, stderr } = evaluate({ payload: write(root, join(root, 'adr/0013-edited.md')), root });
  assert.equal(exitCode, 2);
  // First in the list, not merely somewhere in it: a reader stops at the first line.
  assert.match(stderr.split('\n')[1], /0013-edited\.md/);
});

test('a long error list is summarised rather than pasted whole', () => {
  // A repo installing the hook mid-migration can be a hundred errors deep; the whole list
  // costs more context than the corpus is worth, which is the one way this layer could
  // make a turn worse instead of better.
  const root = mkdtempSync(join(tmpdir(), 'hook-cap-'));
  mkdirSync(join(root, 'adr'));
  const count = 14;
  for (let n = 1; n <= count; n += 1) {
    const id = String(n).padStart(4, '0');
    writeFileSync(join(root, 'adr', `${id}-thing.md`), doc(id, null));
  }

  const { exitCode, stderr } = evaluate({ payload: write(root, join(root, 'adr/0001-thing.md')), root });
  assert.equal(exitCode, 2);
  assert.match(stderr, new RegExp(`${count} error\\(s\\)`));
  assert.match(stderr, /… and 4 more\./);
  assert.equal(stderr.split('\n').filter((l) => l.startsWith('  adr/')).length, 10);
});

// --- the session digest -----------------------------------------------------

const LEDGER = [
  '# Ledger', '', 'Preamble prose that is not an item.', '',
  '## Open', '',
  '- [bug] first open item', '  a continuation line carrying the argument',
  // An indented item, so the top-level anchor is pinned: unanchor the pattern and this
  // sub-item is read as open work of its own.
  '  - [bug] a sub-item of the first, not an item in its own right',
  '- [feature] second open item', '',
  '## Resolved', '',
  '- [bug] a closed item nobody should act on', '',
].join('\n');

test('the digest carries open items only, one line each', () => {
  // A closed item read as open is worse than not reading the ledger at all, and the
  // continuation lines are the argument — which is what LEDGER.md itself is for.
  assert.deepEqual(openLedgerItems(LEDGER), ['- [bug] first open item', '- [feature] second open item']);
});

test('a repo with no ledger produces no digest', () => {
  // Not an error: it is a repo /init-method has not run in yet, and erroring on every
  // session start would be hostile to the one case where nothing is installed.
  assert.equal(buildDigest(mkdtempSync(join(tmpdir(), 'hook-noledger-'))), '');
});

test('the digest stays inside its budget and says what it dropped', () => {
  const root = mkdtempSync(join(tmpdir(), 'hook-digest-'));
  const items = Array.from({ length: 200 }, (_, n) => `- [bug] open item number ${n} with enough prose to cost bytes`);
  writeFileSync(join(root, 'LEDGER.md'), ['# Ledger', '', '## Open', '', ...items, ''].join('\n'));

  const digest = buildDigest(root);
  assert.ok(Buffer.byteLength(digest) <= DIGEST_BUDGET_BYTES,
    `digest is ${Buffer.byteLength(digest)} bytes, over the ${DIGEST_BUDGET_BYTES}-byte budget`);
  // Silent truncation would make the digest lie about being the open list.
  assert.match(digest, /further item\(s\) omitted to stay inside the digest budget/);
  assert.match(digest, /200 of them/);
});

test('an item that fits is not dropped, and nothing claims it was', () => {
  // Reserving the truncation notice's bytes on every item, rather than only when there is
  // going to be a notice, drops an item that would have fitted and then blames the budget
  // for it. A digest that misreports why it is short is worse than a longer one. Found by
  // an adversarial pass (ADR-0017).
  const root = mkdtempSync(join(tmpdir(), 'hook-boundary-'));
  const ledger = join(root, 'LEDGER.md');
  const small = '- [feature] short one';

  // Land the pair exactly on the budget, measured rather than guessed: build a one-item
  // digest, and the slack left over is what a second item may cost. Both counts are
  // single-digit, so the header is the same length in both builds.
  writeFileSync(ledger, ['# Ledger', '', '## Open', '', small, ''].join('\n'));
  const baseline = Buffer.byteLength(buildDigest(root));
  const prefix = '- [bug] ';
  const big = prefix + 'x'.repeat(DIGEST_BUDGET_BYTES - baseline - 1 - prefix.length);

  writeFileSync(ledger, ['# Ledger', '', '## Open', '', big, small, ''].join('\n'));
  const digest = buildDigest(root);

  assert.equal(Buffer.byteLength(digest), DIGEST_BUDGET_BYTES);
  assert.ok(digest.includes(small), 'the second item fits inside the budget and must be kept');
  assert.doesNotMatch(digest, /omitted to stay inside the digest budget/);
});

test('the budget holds at every boundary, not only in the middle of the range', () => {
  // A single mid-range case cannot see an off-by-one in the accounting: the digest is
  // assembled from a head, the items, an optional notice and a trailing newline, and
  // leaving any one of those out of the sum only shows up when an item lands within a byte
  // or two of the cap. Sweeping across the boundary is what pins it — the trailing newline
  // was uncounted, and only a mutation probe noticed (ADR-0022).
  const root = mkdtempSync(join(tmpdir(), 'hook-sweep-'));
  const ledger = join(root, 'LEDGER.md');
  const small = '- [feature] short one';
  const prefix = '- [bug] ';

  writeFileSync(ledger, ['# Ledger', '', '## Open', '', small, ''].join('\n'));
  const baseline = Buffer.byteLength(buildDigest(root));

  for (let offset = -20; offset <= 20; offset += 1) {
    const big = prefix + 'x'.repeat(DIGEST_BUDGET_BYTES - baseline + offset - prefix.length);
    writeFileSync(ledger, ['# Ledger', '', '## Open', '', big, small, ''].join('\n'));
    const bytes = Buffer.byteLength(buildDigest(root));
    assert.ok(bytes <= DIGEST_BUDGET_BYTES,
      `at offset ${offset} the digest is ${bytes} bytes, over the ${DIGEST_BUDGET_BYTES}-byte budget`);
  }
});

test("this repo's own digest is inside the budget", () => {
  // The claim ADR-0027 rests on is that the digest is cheap *here*, on the corpus that
  // ships it. If this repo's ledger ever outgrows the cap, the digest starts truncating
  // and the fix is a better summary, not a bigger budget.
  const digest = buildDigest(join(here, '..'));
  assert.ok(Buffer.byteLength(digest) < DIGEST_BUDGET_BYTES);
  assert.doesNotMatch(digest, /omitted to stay inside the digest budget/);
});

// --- governs delivery (ADR-0030) ----------------------------------------------

/** A repo whose decisions govern `src/`: ADR-0001 governs every file there, ADR-0002 only
 *  `src/b.ts`. No source file need exist: delivery reads the records, never the target. */
function governedRepo() {
  const root = mkdtempSync(join(tmpdir(), 'hook-governs-'));
  mkdirSync(join(root, 'adr'));
  const record = (id, governs) => `---\nid: '${id}'\ntitle: "Rule ${id}"\ntype: architecture\n`
    + `status: accepted\ndate: 2026-12-10\nsupersedes: []\nsuperseded_by: []\ngoverns: [${governs}]\n---\n\n## Context\n\nx.\n`;
  writeFileSync(join(root, 'adr', '0001-one.md'), record('0001', 'src/**'));
  writeFileSync(join(root, 'adr', '0002-two.md'), record('0002', 'src/b.ts'));
  return { root, store: mkdtempSync(join(tmpdir(), 'hook-store-')) };
}

const SESSION = 'b2f1c3a4-0000-4000-8000-000000000001';

/** A `PreToolUse` payload of the measured shape: a subagent's carries its parent's
 *  `session_id` plus its own `agent_id`, the main thread's carries no `agent_id`. */
const edit = (root, file, { agent, tool = 'Edit', session = SESSION } = {}) => ({
  hook_event_name: 'PreToolUse',
  session_id: session,
  ...(agent ? { agent_id: agent } : {}),
  tool_name: tool,
  tool_input: tool === 'NotebookEdit' ? { notebook_path: join(root, file) } : { file_path: join(root, file) },
});

const compacted = ({ agent, source = 'compact' } = {}) => ({
  hook_event_name: 'SessionStart', session_id: SESSION, source, ...(agent ? { agent_id: agent } : {}),
});

/** The deny's reason, or null when the edit is allowed. */
function denied(result) {
  if (result.stdout === '') return null;
  const output = JSON.parse(result.stdout).hookSpecificOutput;
  assert.equal(output.permissionDecision, 'deny');
  return output.permissionDecisionReason;
}

test('the first edit to a governed file is denied naming each decision, and the retry is allowed', () => {
  const { root, store } = governedRepo();
  const first = governsHook({ payload: edit(root, 'src/b.ts'), root, store });

  // Exit 0 with a JSON deny, not exit 2: the deny is what the model reads as "read this
  // first", where exit 2 reads as a broken hook to route around (ADR-0030 decision 6).
  assert.equal(first.exitCode, 0);
  const reason = denied(first);
  assert.match(reason, /ADR-0001 "Rule 0001" \(adr\/0001-one\.md\)/);
  assert.match(reason, /ADR-0002 "Rule 0002" \(adr\/0002-two\.md\)/);

  assert.equal(denied(governsHook({ payload: edit(root, 'src/b.ts'), root, store })), null);
});

test('delivery is per decision: a decision already read is not listed again, a new one is', () => {
  const { root, store } = governedRepo();
  governsHook({ payload: edit(root, 'src/a.ts'), root, store }); // delivers ADR-0001 only

  const reason = denied(governsHook({ payload: edit(root, 'src/b.ts'), root, store }));
  assert.match(reason, /ADR-0002/);
  assert.doesNotMatch(reason, /ADR-0001/);
  // Per decision, not per path: the decision read for src/a.ts covers every file it governs.
  assert.equal(denied(governsHook({ payload: edit(root, 'src/c.ts'), root, store })), null);
});

test('an ungoverned file, a file outside the repo and a relative path are allowed untouched', () => {
  const { root, store } = governedRepo();
  for (const payload of [
    edit(root, 'lib/x.ts'),
    { ...edit(root, 'src/a.ts'), tool_input: { file_path: join(tmpdir(), 'src/a.ts') } },
    { ...edit(root, 'src/a.ts'), tool_input: { file_path: 'src/a.ts' } },
  ]) {
    assert.deepEqual(governsHook({ payload, root, store }), { exitCode: 0, stdout: '', stderr: '' });
  }
  // Nothing was delivered by any of them, so the real first edit is still denied.
  assert.notEqual(denied(governsHook({ payload: edit(root, 'src/a.ts'), root, store })), null);
});

test('a NotebookEdit target is read from notebook_path', () => {
  const { root, store } = governedRepo();
  assert.notEqual(denied(governsHook({ payload: edit(root, 'src/n.ipynb', { tool: 'NotebookEdit' }), root, store })), null);
});

test('a subagent is denied once even after the main thread had the decision delivered', () => {
  // Its hook sees the parent's session id (measured 2026-12-10). Keyed by session alone,
  // it would edit past a decision it never read.
  const { root, store } = governedRepo();
  governsHook({ payload: edit(root, 'src/a.ts'), root, store });

  assert.notEqual(denied(governsHook({ payload: edit(root, 'src/a.ts', { agent: 'ab034ddcd700ba034' }), root, store })), null);
  assert.equal(denied(governsHook({ payload: edit(root, 'src/a.ts', { agent: 'ab034ddcd700ba034' }), root, store })), null);
});

test('compaction re-arms only the context that compacted', () => {
  const { root, store } = governedRepo();
  const agent = 'ab034ddcd700ba034';
  governsHook({ payload: edit(root, 'src/a.ts'), root, store });
  governsHook({ payload: edit(root, 'src/a.ts', { agent }), root, store });

  assert.deepEqual(governsHook({ payload: compacted(), root, store }), { exitCode: 0, stdout: '', stderr: '' });

  assert.notEqual(denied(governsHook({ payload: edit(root, 'src/a.ts'), root, store })), null);
  assert.equal(denied(governsHook({ payload: edit(root, 'src/a.ts', { agent }), root, store })), null);
});

test('a cleared context is re-armed too, and a resumed one is not', () => {
  const { root, store } = governedRepo();
  governsHook({ payload: edit(root, 'src/a.ts'), root, store });
  governsHook({ payload: compacted({ source: 'resume' }), root, store });
  assert.equal(denied(governsHook({ payload: edit(root, 'src/a.ts'), root, store })), null);

  governsHook({ payload: compacted({ source: 'clear' }), root, store });
  assert.notEqual(denied(governsHook({ payload: edit(root, 'src/a.ts'), root, store })), null);
});

test('an unwritable store allows the edit with a non-blocking error, so no deny repeats forever', () => {
  const { root } = governedRepo();
  // A regular file where the store directory should be: mkdir under it fails for every
  // user, root included, which a permission bit would not.
  const store = join(mkdtempSync(join(tmpdir(), 'hook-store-')), 'not-a-dir');
  writeFileSync(store, '');

  const result = governsHook({ payload: edit(root, 'src/a.ts'), root, store });
  assert.equal(result.exitCode, 1, 'exit 1 is the non-blocking error: shown to the operator, edit proceeds');
  assert.equal(result.stdout, '', 'a deny it cannot record must not be issued');
  assert.match(result.stderr, /edit allowed without delivering/);
});

test('an id unsafe as a path segment takes the same allow-with-error path', () => {
  const { root, store } = governedRepo();
  for (const payload of [edit(root, 'src/a.ts', { session: '../escape' }), edit(root, 'src/a.ts', { agent: 'a/b' })]) {
    const result = governsHook({ payload, root, store });
    assert.equal(result.exitCode, 1);
    assert.equal(result.stdout, '');
  }
});

test('a record id unsafe as a path segment never becomes a marker path', () => {
  // The decision id comes from a record in the repo, so a cloned repo chooses it. Found by
  // the adversarial pass: `id: ../pwn` created an empty file outside the context's store.
  const { root, store } = governedRepo();
  writeFileSync(join(root, 'adr', '0003-bad.md'), `---\nid: '../pwn'\ntitle: "Bad"\ntype: architecture\n`
    + `status: accepted\ndate: 2026-12-10\nsupersedes: []\nsuperseded_by: []\ngoverns: [src/**]\n---\n\n## Context\n\nx.\n`);
  const result = governsHook({ payload: edit(root, 'src/a.ts'), root, store });
  assert.equal(result.exitCode, 1);
  assert.equal(result.stdout, '');
  assert.equal(existsSync(join(store, SESSION, 'pwn')), false, 'nothing written beside the context');
});

test('a governed file whose name starts with two dots is inside the repo, not outside it', () => {
  // A string-prefix test read `..env` as a path climbing out of the root and allowed it.
  const { root, store } = governedRepo();
  writeFileSync(join(root, 'adr', '0003-dots.md'), `---\nid: '0003'\ntitle: "Dots"\ntype: architecture\n`
    + `status: accepted\ndate: 2026-12-10\nsupersedes: []\nsuperseded_by: []\ngoverns: [..env]\n---\n\n## Context\n\nx.\n`);
  assert.match(denied(governsHook({ payload: edit(root, '..env'), root, store })) ?? '', /ADR-0003/);
});

test('the overflow notice quotes the path, so the command it names runs as written', () => {
  const many = Array.from({ length: 40 }, (_, i) => ({ id: String(i).padStart(4, '0'), title: 'x'.repeat(60), path: `adr/${i}.md` }));
  assert.match(denyReason(many, "src/a b's.ts"), /--governing 'src\/a b'\\''s\.ts'`$/);
});

test('an event the hook is not wired for fails loud', () => {
  const { root, store } = governedRepo();
  assert.throws(() => governsHook({ payload: { hook_event_name: 'PostToolUse' }, root, store }), /unexpected hook event/);
});

test('the deny reason stays within its cap at and past the boundary, and names the rest', () => {
  // Swept across the boundary for the reason the digest is: an off-by-one in the
  // accounting only shows when the list lands within a byte of the cap.
  const decision = (id, titleBytes) => ({ id, title: 'x'.repeat(titleBytes), path: `adr/${id}-d.md` });
  const fits = Buffer.byteLength(denyReason([decision('0001', 0)], 'src/a.ts'));
  const exact = REASON_CAP_BYTES - fits;

  const atCap = denyReason([decision('0001', exact)], 'src/a.ts');
  assert.equal(Buffer.byteLength(atCap), REASON_CAP_BYTES, 'a list that exactly fits is shown whole');
  assert.doesNotMatch(atCap, /more:/);

  for (let extra = 1; extra <= 40; extra += 1) {
    const reason = denyReason([decision('0001', 10), decision('0002', exact - 10 + extra)], 'src/a.ts');
    assert.ok(Buffer.byteLength(reason) <= REASON_CAP_BYTES, `${Buffer.byteLength(reason)} bytes at +${extra}`);
    assert.match(reason, /ADR-0001/);
    assert.match(reason, /and 1 more: `node scripts\/lint-docs\.mjs --governing 'src\/a\.ts'`/);
  }
});
