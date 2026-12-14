// Behaviour fixtures for /init-method (ADR-0006). Run: node --test
//
// These build throwaway git repos under os.tmpdir() rather than committing fixture
// trees, because the behaviours under test are *filesystem states* — a symlink, a
// missing hook, a drifted copy — which a checked-in fixture cannot carry faithfully
// (git stores no broken symlink targets and no .git/hooks).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync, lstatSync, readlinkSync, readFileSync, appendFileSync, readdirSync, symlinkSync, chmodSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { initMethod } from '../scripts/init-method.mjs';

const TOOLKIT = dirname(dirname(fileURLToPath(import.meta.url)));

const ADR = `---
id: '0001'
title: "A first decision"
type: architecture
status: accepted
date: 2026-01-01
supersedes: []
superseded_by: []
---

# ADR-0001 — A first decision

## Context
## Decision
## Consequences
`;

/** A git repo with one valid ADR. Removed on exit. */
function scratchRepo({ withAdr = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'init-method-'));
  const target = join(root, 'repo');
  mkdirSync(target, { recursive: true });
  execFileSync('git', ['init', '--quiet'], { cwd: target });
  if (withAdr) {
    mkdirSync(join(target, 'adr'), { recursive: true });
    writeFileSync(join(target, 'adr', '0001-a-first-decision.md'), ADR);
  }
  process.on('exit', () => rmSync(root, { recursive: true, force: true }));
  return { root, target };
}

const run = (opts) => initMethod({ toolkit: TOOLKIT, ...opts });
const statuses = (actions, path) => actions.filter((a) => a.path.endsWith(path)).map((a) => a.status);

test('a dry run writes nothing at all', () => {
  const { target } = scratchRepo();
  const { actions } = run({ target });

  assert.ok(actions.some((a) => a.status === 'would'));
  assert.equal(existsSync(join(target, 'CLAUDE.md')), false);
  assert.equal(existsSync(join(target, 'scripts', 'lint-docs.mjs')), false);
  assert.equal(existsSync(join(target, '.git', 'hooks', 'pre-commit')), false);
});

test('--apply scaffolds, vendors, indexes, and hooks', () => {
  const { target } = scratchRepo();
  const { problems } = run({ target, apply: true });

  assert.equal(problems, 0);
  assert.ok(existsSync(join(target, 'CLAUDE.md')));
  assert.ok(existsSync(join(target, 'LEDGER.md')));
  assert.ok(existsSync(join(target, 'scripts', 'lint-docs.mjs')));
  assert.ok(existsSync(join(target, 'adr', 'INDEX.md')));

  const hook = join(target, '.git', 'hooks', 'pre-commit');
  assert.ok(lstatSync(hook).isSymbolicLink());
  assert.equal(readlinkSync(hook), '../../.claude/hooks/pre-commit');
  assert.ok(existsSync(hook), 'the hook symlink must resolve, not merely exist');
});

test('an unwired verify script blocks the hook but not the rest of the install', () => {
  const { target } = scratchRepo();
  mkdirSync(join(target, 'scripts'), { recursive: true });
  writeFileSync(join(target, 'scripts', 'thing-verify.mjs'), '// never wired\n');
  writeFileSync(join(target, 'package.json'), JSON.stringify({ name: 'x', scripts: {} }));

  const { actions, problems } = run({ target,apply: true });

  assert.ok(problems > 0);
  assert.ok(actions.some((a) => a.status === 'problem' && /REFUSING to install the pre-commit hook/.test(a.message)));
  assert.equal(existsSync(join(target, '.git', 'hooks', 'pre-commit')), false, 'a red corpus must not receive a hook');
  // Everything that cannot brick the repo still lands, so a re-run after wiring is cheap.
  assert.ok(existsSync(join(target, 'CLAUDE.md')));
  assert.ok(existsSync(join(target, 'scripts', 'lint-docs.mjs')));
});

test('wiring the script and re-running installs the hook', () => {
  const { target } = scratchRepo();
  mkdirSync(join(target, 'scripts'), { recursive: true });
  writeFileSync(join(target, 'scripts', 'thing-verify.mjs'), '// wired below\n');
  writeFileSync(join(target, 'package.json'), JSON.stringify({ name: 'x', scripts: {} }));
  run({ target,apply: true });

  writeFileSync(join(target, 'package.json'), JSON.stringify({
    name: 'x',
    scripts: { 'verify:thing': 'node scripts/thing-verify.mjs' },
  }));
  const { problems } = run({ target,apply: true });

  assert.equal(problems, 0);
  assert.ok(existsSync(join(target, '.git', 'hooks', 'pre-commit')));
});

test('an existing CLAUDE.md is kept, never overwritten', () => {
  const { target } = scratchRepo();
  writeFileSync(join(target, 'CLAUDE.md'), '# Ours, hand-written\n');

  const { actions } = run({ target,apply: true });

  assert.deepEqual(statuses(actions, 'CLAUDE.md').slice(0, 1), ['keep']);
  assert.equal(readFileSync(join(target, 'CLAUDE.md'), 'utf8'), '# Ours, hand-written\n');
});

test('--check fails on a removed hook and on a drifted copy', () => {
  const { target } = scratchRepo();
  run({ target,apply: true });
  assert.equal(run({ target,mode: 'check' }).problems, 0);

  rmSync(join(target, '.git', 'hooks', 'pre-commit'));
  appendFileSync(join(target, 'scripts', 'lint-docs.mjs'), '\n// local edit\n');
  const { actions, problems } = run({ target,mode: 'check' });

  assert.equal(problems, 2);
  assert.ok(actions.some((a) => a.status === 'problem' && /no hook installed/.test(a.message)));
  assert.ok(actions.some((a) => a.status === 'problem' && /drifted from the toolkit/.test(a.message)));
});

// --- the hook layer (stele:ADR-0032) ------------------------------------------

const HOOK_SCRIPTS = ['post-tool-lint.mjs', 'pre-edit-governs.mjs', 'session-digest.mjs'];

test('--apply vendors the scripts the plugin runs, and --check calls an edited one a problem', () => {
  const { target } = scratchRepo();
  run({ target, apply: true });

  for (const name of HOOK_SCRIPTS) {
    assert.equal(
      readFileSync(join(target, '.claude', 'hooks', name), 'utf8'),
      readFileSync(join(TOOLKIT, '.claude', 'hooks', name), 'utf8'),
      name,
    );
  }
  appendFileSync(join(target, '.claude', 'hooks', 'pre-edit-governs.mjs'), '\n// local edit\n');
  const { actions } = run({ target, mode: 'check' });
  assert.deepEqual(statuses(actions, 'pre-edit-governs.mjs'), ['problem']);
});

test('the install offers the plugin and writes no settings, since installing it writes them', () => {
  const { target } = scratchRepo();
  const install = run({ target, apply: true });
  const update = run({ target, mode: 'update', apply: true });

  assert.equal(existsSync(join(target, '.claude', 'settings.json')), false);
  for (const { actions } of [install, update]) {
    const offer = actions.filter((a) => a.status === 'opt-in').map((a) => a.message).join('\n');
    assert.match(offer, /claude plugin marketplace add Isonimus\/stele/);
    assert.match(offer, /claude plugin install stele@stele --scope project/);
  }
});

test('--update restores a drifted copy and touches nothing else', () => {
  const { target } = scratchRepo();
  run({ target,apply: true });
  appendFileSync(join(target, 'scripts', 'lint-docs.mjs'), '\n// local edit\n');
  writeFileSync(join(target, 'CLAUDE.md'), '# edited since install\n');

  run({ target,mode: 'update', apply: true });

  assert.equal(
    readFileSync(join(target, 'scripts', 'lint-docs.mjs'), 'utf8'),
    readFileSync(join(TOOLKIT, 'scripts', 'lint-docs.mjs'), 'utf8'),
  );
  assert.equal(readFileSync(join(target, 'CLAUDE.md'), 'utf8'), '# edited since install\n');
});

// --update replaces the index generator, so a release that changes the generator's output
// stales every installed index at once; left alone, the hook then blocks the next commit.
// Seen 2026-12-11 updating dupin to 0.5.0.
test('--update regenerates an index the new generator would write differently', () => {
  const { target } = scratchRepo();
  run({ target, apply: true });
  const index = join(target, 'adr', 'INDEX.md');
  const current = readFileSync(index, 'utf8');
  writeFileSync(index, current.replace('node scripts/build-index.mjs', 'npm run index'));

  const dryRun = run({ target, mode: 'update' });
  assert.deepEqual(statuses(dryRun.actions, join('adr', 'INDEX.md')), ['would']);
  assert.notEqual(readFileSync(index, 'utf8'), current, 'a dry run wrote the index');

  run({ target, mode: 'update', apply: true });
  assert.equal(readFileSync(index, 'utf8'), current);
  assert.deepEqual(statuses(run({ target, mode: 'check' }).actions, join('adr', 'INDEX.md')), ['ok']);
});

test('--update rebuilds the index of a repo whose adr directory is gone', () => {
  const { target } = scratchRepo();
  run({ target, apply: true });
  rmSync(join(target, 'adr'), { recursive: true });

  run({ target, mode: 'update', apply: true });
  assert.deepEqual(statuses(run({ target, mode: 'check' }).actions, join('adr', 'INDEX.md')), ['ok']);
});

test('--check accepts an index the repo ignores, missing or stale, and no other', () => {
  const { target } = scratchRepo();
  run({ target, apply: true });
  const index = join(target, 'adr', 'INDEX.md');
  const verdict = () => statuses(run({ target, mode: 'check' }).actions, join('adr', 'INDEX.md'));

  rmSync(index);
  assert.deepEqual(verdict(), ['problem'], 'missing and not ignored');
  writeFileSync(join(target, '.gitignore'), 'adr/INDEX.md\n');
  assert.deepEqual(verdict(), ['ok'], 'missing and ignored');
  writeFileSync(index, 'stale');
  assert.deepEqual(verdict(), ['ok'], 'stale and ignored');
  execFileSync('git', ['add', '--force', 'adr/INDEX.md'], { cwd: target });
  assert.deepEqual(verdict(), ['problem'], 'ignored but tracked, so still checked');
});

// A dry run that never ran the incoming linter said "0 problem(s)" for an update that then
// reported 393 errors. Seen 2026-12-14 on bida-ia.
test('an --update dry run reports what the incoming linter will, and writes nothing', () => {
  const { target } = scratchRepo();
  run({ target, apply: true });
  writeFileSync(join(target, 'adr', '0002-bad-date.md'), ADR.replace("'0001'", "'0002'").replace('2026-01-01', 'yesterday'));
  const index = readFileSync(join(target, 'adr', 'INDEX.md'), 'utf8');

  const dryRun = run({ target, mode: 'update' });

  const [finding, summary, ...rest] = dryRun.actions.filter((a) => a.status === 'problem');
  assert.equal(rest.length, 0);
  assert.equal(finding.path, join(target, 'adr', '0002-bad-date.md'), 'names the file in the repo, not in the preview');
  assert.match(finding.message, /^R1 date "yesterday"/);
  assert.match(summary.message, /1 lint error/);
  assert.equal(readFileSync(join(target, 'adr', 'INDEX.md'), 'utf8'), index);
  assert.equal(dryRun.problems, run({ target, mode: 'update', apply: true }).problems, 'the dry run must predict the apply');
});

test('an --update dry run does not report an error the update itself fixes', () => {
  const { target } = scratchRepo();
  run({ target, apply: true });
  // CLAUDE.md links to the quality bar, so its absence is an R15 error until it is copied back.
  rmSync(join(target, 'docs', 'quality-bar.md'));
  // An untouched command with a dead citation, as an older release could have shipped it.
  const command = join(target, '.claude', 'commands', 'adr.md');
  const old = 'See ADR-0999.\n';
  writeFileSync(command, old);
  const provenance = join(target, '.claude', '.stele-vendored.json');
  const recorded = JSON.parse(readFileSync(provenance, 'utf8'));
  recorded.commands['.claude/commands/adr.md'] = createHash('sha256').update(old).digest('hex');
  writeFileSync(provenance, JSON.stringify(recorded));
  assert.ok(run({ target, mode: 'check' }).actions.some((a) => /2 lint error/.test(a.message)), 'the repo is red before the update');

  assert.equal(run({ target, mode: 'update' }).problems, 0);
  assert.equal(existsSync(join(target, 'docs', 'quality-bar.md')), false, 'the dry run wrote to the repo');
  assert.equal(run({ target, mode: 'update', apply: true }).problems, 0);
});

test('an --update dry run names a folder it cannot read instead of crashing', { skip: process.getuid?.() === 0 && 'root can read a chmod 000 folder' }, () => {
  const { target } = scratchRepo();
  run({ target, apply: true });
  const secret = join(target, 'adr', 'secret');
  mkdirSync(secret);
  chmodSync(secret, 0o000);
  try {
    const problems = run({ target, mode: 'update' }).actions.filter((a) => a.status === 'problem');
    assert.ok(problems.some((a) => a.path === secret && /R17/.test(a.message)), JSON.stringify(problems));
  } finally {
    chmodSync(secret, 0o755);
  }
});

test('--apply vendors every slash command the toolkit ships', () => {
  const { target } = scratchRepo();
  run({ target,apply: true });

  for (const name of readdirSync(join(TOOLKIT, '.claude', 'commands')).filter((n) => n.endsWith('.md'))) {
    const vendored = join(target, '.claude', 'commands', name);
    assert.ok(existsSync(vendored), `${name} was not vendored`);
    assert.equal(readFileSync(vendored, 'utf8'), readFileSync(join(TOOLKIT, '.claude', 'commands', name), 'utf8'));
  }
});

test('a repo edit to a command survives --apply and is reported, not counted against a clean check', () => {
  const { target } = scratchRepo();
  run({ target,apply: true });
  const slice = join(target, '.claude', 'commands', 'slice.md');
  writeFileSync(slice, '# our own slice workflow\n');

  const install = run({ target,apply: true });
  assert.equal(readFileSync(slice, 'utf8'), '# our own slice workflow\n', 'an install must not clobber an adapted command');
  assert.deepEqual(statuses(install.actions, 'commands/slice.md'), ['keep']);

  const { actions, problems } = run({ target,mode: 'check' });
  assert.equal(problems, 0, 'command drift is informational — the install is not broken');
  assert.deepEqual(statuses(actions, 'commands/slice.md'), ['local']);
});

// ADR-0024. The quality bar is the standard a slice's Definition of Done is measured
// against, so a repo that gets `/slice` and R13 without it gets the demand and not the
// standard. It rides the adaptable rules rather than the machinery ones: a repo whose stack
// has no `any` should cut that rule, and cutting it is use, not drift.
const QUALITY_BAR = join('docs', 'quality-bar.md');

test('--apply vendors the quality bar the Definition of Done is measured against', () => {
  const { target } = scratchRepo();
  run({ target, apply: true });

  const vendored = join(target, QUALITY_BAR);
  assert.ok(existsSync(vendored), 'the quality bar was not vendored');
  assert.equal(readFileSync(vendored, 'utf8'), readFileSync(join(TOOLKIT, QUALITY_BAR), 'utf8'));
});

test('the scaffolded CLAUDE.md points at the bar it was shipped with', () => {
  // The pair is the invariant, not either file: a template citing a path nothing installs
  // is the state ADR-0016 left `/init-method` in, where prose told readers about a file the
  // installer had stopped writing.
  const { target } = scratchRepo();
  run({ target, apply: true });

  assert.match(readFileSync(join(target, 'CLAUDE.md'), 'utf8'), /docs\/quality-bar\.md/);
});

test('--update keeps a repo that cut a rule from its own quality bar', () => {
  const { target } = scratchRepo();
  run({ target, apply: true });
  const ours = '# Quality bar\n\nNo `any` does not apply to a Python repo.\n';
  writeFileSync(join(target, QUALITY_BAR), ours);

  const { actions } = run({ target, mode: 'update', apply: true });

  assert.equal(readFileSync(join(target, QUALITY_BAR), 'utf8'), ours);
  assert.deepEqual(statuses(actions, 'quality-bar.md'), ['keep']);
});

test('--check counts an untouched but stale quality bar as a problem', () => {
  // Same reasoning as a stale command (ADR-0023 §5): a bar nobody adapted and that is behind
  // the toolkit is a repo missing a fix, not an unusual install. A rule added to the bar
  // after a real incident has to be able to reach the repos that installed it.
  const { target } = scratchRepo();
  run({ target, apply: true });
  writeFileSync(join(target, QUALITY_BAR), '# an older release\n');
  const record = JSON.parse(readFileSync(join(target, PROVENANCE), 'utf8'));
  record.commands[QUALITY_BAR] = sha256('# an older release\n');
  writeFileSync(join(target, PROVENANCE), JSON.stringify(record, null, 2));

  const { actions, problems } = run({ target, mode: 'check' });

  assert.equal(problems, 1);
  assert.deepEqual(statuses(actions, 'quality-bar.md'), ['problem']);

  run({ target, mode: 'update', apply: true });
  assert.equal(
    readFileSync(join(target, QUALITY_BAR), 'utf8'),
    readFileSync(join(TOOLKIT, QUALITY_BAR), 'utf8'),
  );
});

// ADR-0023. `--update` used to overwrite every command whose bytes differed, which made
// taking a machinery fix and keeping a local adaptation mutually exclusive — the incident
// in `pull_request`, whose correct `/adr` fix an update would have silently reverted.
const COMMANDS = '.claude/commands';
const PROVENANCE = join('.claude', '.stele-vendored.json');
const toolkitCommand = (name) => readFileSync(join(TOOLKIT, COMMANDS, name), 'utf8');
const adapt = (target, name, text) => writeFileSync(join(target, COMMANDS, name), text);
const installed = (target, name) => readFileSync(join(target, COMMANDS, name), 'utf8');
const sha256 = (text) => createHash('sha256').update(text).digest('hex');

/**
 * Rewinds a command to an older release *and* says the toolkit handed that older text over
 * — the on-disk shape of "this repo is behind and has not touched the file". Editing the
 * file alone would produce an adaptation, which is the state this one has to be told from.
 */
function rewind(target, name, older) {
  adapt(target, name, older);
  const path = join(target, PROVENANCE);
  const record = JSON.parse(readFileSync(path, 'utf8'));
  record.commands[`${COMMANDS}/${name}`] = sha256(older);
  writeFileSync(path, JSON.stringify(record, null, 2));
}

test('--update keeps a locally adapted command instead of discarding it', () => {
  const { target } = scratchRepo();
  run({ target, apply: true });
  adapt(target, 'slice.md', '# our own slice workflow\n');

  const { actions } = run({ target, mode: 'update', apply: true });

  assert.equal(installed(target, 'slice.md'), '# our own slice workflow\n');
  assert.deepEqual(statuses(actions, 'commands/slice.md'), ['keep']);
});

test('--update --force is the way to discard a local adaptation', () => {
  const { target } = scratchRepo();
  run({ target, apply: true });
  adapt(target, 'slice.md', '# our own slice workflow\n');

  run({ target, mode: 'update', apply: true, force: true });

  assert.equal(installed(target, 'slice.md'), toolkitCommand('slice.md'));
});

test('--update refreshes a command the repo never touched', () => {
  const { target } = scratchRepo();
  run({ target, apply: true });
  rewind(target, 'slice.md', '# an older release of /slice\n');

  const { actions } = run({ target, mode: 'update', apply: true });

  assert.equal(installed(target, 'slice.md'), toolkitCommand('slice.md'), 'an unmodified command must take the fix');
  assert.deepEqual(statuses(actions, 'commands/slice.md'), ['wrote']);
});

test('--check calls an unmodified stale command a problem and an adaptation information', () => {
  const { target } = scratchRepo();
  run({ target, apply: true });

  adapt(target, 'slice.md', '# our own slice workflow\n');
  rewind(target, 'audit.md', '# an older release of /audit\n');

  const { actions, problems } = run({ target, mode: 'check' });

  assert.deepEqual(statuses(actions, 'commands/slice.md'), ['local'], 'an adaptation is the repo exercising ADR-0007');
  assert.deepEqual(statuses(actions, 'commands/audit.md'), ['problem'], 'behind and unmodified is a repo missing a fix');
  assert.equal(problems, 1);
});

test('a command differing with no record is kept, because it cannot be told from an adaptation', () => {
  const { target } = scratchRepo();
  run({ target, apply: true });
  adapt(target, 'slice.md', '# adapted before the record existed\n');
  rmSync(join(target, PROVENANCE));

  const { actions } = run({ target, mode: 'update', apply: true });

  assert.equal(installed(target, 'slice.md'), '# adapted before the record existed\n');
  assert.deepEqual(statuses(actions, 'commands/slice.md'), ['keep']);
});

test('an unreadable record is reported and overwrites nothing', () => {
  const { target } = scratchRepo();
  run({ target, apply: true });
  adapt(target, 'slice.md', '# our own slice workflow\n');
  writeFileSync(join(target, PROVENANCE), '{ not json');

  const { actions } = run({ target, mode: 'update', apply: true });

  assert.equal(installed(target, 'slice.md'), '# our own slice workflow\n');
  assert.deepEqual(statuses(actions, '.stele-vendored.json').slice(0, 1), ['problem'], 'a record we cannot read is said out loud, not swallowed');
});

test('an install predating the record acquires one from the commands that already match', () => {
  const { target } = scratchRepo();
  run({ target, apply: true });
  rmSync(join(target, PROVENANCE));

  run({ target, apply: true });

  const record = JSON.parse(readFileSync(join(target, PROVENANCE), 'utf8'));
  assert.equal(record.commands[`${COMMANDS}/slice.md`], sha256(toolkitCommand('slice.md')));
});

test('a dry run writes no vendoring record', () => {
  const { target } = scratchRepo();
  run({ target });

  assert.equal(existsSync(join(target, PROVENANCE)), false, 'the record must describe what is on disk, not what was planned');
});

test('a deleted command is reported by --check without failing it', () => {
  const { target } = scratchRepo();
  run({ target,apply: true });
  rmSync(join(target, '.claude', 'commands', 'audit.md'));

  const { actions, problems } = run({ target,mode: 'check' });

  assert.equal(problems, 0, 'a repo may decline a command; only machinery drift is a problem');
  assert.deepEqual(statuses(actions, 'commands/audit.md'), ['missing']);
});

const FRAMEWORK_CONFIG = `repos:
  - repo: https://github.com/astral-sh/ruff-pre-commit
    rev: v0.8.4
    hooks:
      - id: ruff
`;

test('a dry run over a repo with no adr/ does not predict a refusal that --apply disproves', () => {
  const { target } = scratchRepo({ withAdr: false });

  const dry = run({ target });
  assert.equal(dry.problems, 0, 'the plan must not report a corpus error against a directory it plans to create');
  assert.ok(dry.actions.some((a) => a.path.endsWith('hooks/pre-commit') && a.status === 'would'));

  // ...and the plan holds: applying it really does install the hook.
  assert.equal(run({ target,apply: true }).problems, 0);
  assert.ok(existsSync(join(target, '.git', 'hooks', 'pre-commit')));
});

test('a repo using the pre-commit framework gets the checks composed, not a symlink', () => {
  const { target } = scratchRepo();
  writeFileSync(join(target, '.pre-commit-config.yaml'), FRAMEWORK_CONFIG);

  run({ target,apply: true });

  const config = readFileSync(join(target, '.pre-commit-config.yaml'), 'utf8');
  assert.ok(config.startsWith(FRAMEWORK_CONFIG), 'the existing config must survive verbatim');
  assert.match(config, /id: stele-docs/);
  assert.match(config, /entry: sh \.claude\/hooks\/pre-commit$/m, 'the entry runs the hook that checks the commit (ADR-0029)');
  assert.equal(
    existsSync(join(target, '.git', 'hooks', 'pre-commit')),
    false,
    'the framework owns that file — taking it would be silently undone by `pre-commit install`',
  );
});

test('composing is idempotent — a second run appends nothing', () => {
  const { target } = scratchRepo();
  writeFileSync(join(target, '.pre-commit-config.yaml'), FRAMEWORK_CONFIG);
  run({ target,apply: true });
  const once = readFileSync(join(target, '.pre-commit-config.yaml'), 'utf8');

  run({ target,apply: true });

  const twice = readFileSync(join(target, '.pre-commit-config.yaml'), 'utf8');
  assert.equal(twice, once, 'a re-run must not append a second copy');
  assert.equal(twice.match(/id: stele-docs/g)?.length, 1, 'the block must be present exactly once');
});

test('a configured-but-uninstalled framework is a problem, because nothing runs at all', () => {
  const { target } = scratchRepo();
  writeFileSync(join(target, '.pre-commit-config.yaml'), FRAMEWORK_CONFIG);
  run({ target,apply: true });

  const { actions, problems } = run({ target,mode: 'check' });

  assert.equal(problems, 1);
  assert.ok(actions.some((a) => a.status === 'problem' && /`pre-commit install`/.test(a.message)));

  // Once the framework's own dispatcher exists, the install is complete.
  mkdirSync(join(target, '.git', 'hooks'), { recursive: true });
  writeFileSync(join(target, '.git', 'hooks', 'pre-commit'), '#!/bin/sh\n# framework\n');
  assert.equal(run({ target,mode: 'check' }).problems, 0);
});

/** The block /init-method composed before ADR-0029, verbatim: entries reading the working
 *  tree, which the framework's stash does not make equal to the commit. */
const WORKING_TREE_BLOCK = `
  - repo: local
    hooks:
      - id: stele-docs
        name: doc invariants hold
        entry: node scripts/lint-docs.mjs .
        language: system
        pass_filenames: false
        always_run: true
      - id: stele-index
        name: adr/INDEX.md matches the corpus
        entry: node scripts/build-index.mjs --check .
        language: system
        pass_filenames: false
        always_run: true
`;

test('a composed block that reads the working tree is a problem, and is left for the operator', () => {
  const { target } = scratchRepo();
  run({ target, apply: true });
  const config = `${FRAMEWORK_CONFIG}${WORKING_TREE_BLOCK}`;
  writeFileSync(join(target, '.pre-commit-config.yaml'), config);
  mkdirSync(join(target, '.git', 'hooks'), { recursive: true });
  writeFileSync(join(target, '.git', 'hooks', 'pre-commit'), '#!/bin/sh\n# framework\n');

  for (const mode of ['check', 'update']) {
    const { actions } = run({ target, mode, apply: true });
    assert.ok(
      actions.some((a) => a.status === 'problem' && a.path.endsWith('.pre-commit-config.yaml') && /working tree/.test(a.message)),
      `--${mode} must report the block that checks the working tree`,
    );
  }
  assert.equal(readFileSync(join(target, '.pre-commit-config.yaml'), 'utf8'), config, 'a config we do not own is never rewritten (ADR-0008)');
});

test('an unrecognised pre-commit config is refused, never guessed at', () => {
  const { target } = scratchRepo();
  writeFileSync(join(target, '.pre-commit-config.yaml'), 'something: else\n');

  const { actions, problems } = run({ target,apply: true });

  assert.ok(problems > 0);
  assert.ok(actions.some((a) => a.status === 'problem' && /refusing to edit it/.test(a.message)));
  assert.equal(readFileSync(join(target, '.pre-commit-config.yaml'), 'utf8'), 'something: else\n');
});

test('a directory that is not a git repo is refused', () => {
  const { root } = scratchRepo();
  const notARepo = join(root, 'plain');
  mkdirSync(notARepo, { recursive: true });

  const { actions, problems } = run({ target: notARepo, apply: true });

  assert.equal(problems, 1);
  assert.match(actions[0].message, /not a git repository/);
});

test('the CLI entry point runs when invoked through a symlink, as every npm bin is', () => {
  // Regression (ADR-0015 amendment): npm links node_modules/.bin/stele → init-method.mjs, so
  // the published bin is always run via a symlink. process.argv[1] is then the LINK path while
  // import.meta.url resolves to the real file; a raw `file://${argv[1]}` guard is false and
  // main() silently never runs — `npx @isonimus/stele … --apply` exits 0 and scaffolds nothing.
  // Every other test drives initMethod() directly and so never exercised the entry guard.
  const { root, target } = scratchRepo();
  const link = join(root, 'stele-bin'); // stand-in for node_modules/.bin/stele
  symlinkSync(join(TOOLKIT, 'scripts', 'init-method.mjs'), link);

  execFileSync('node', [link, target, '--apply']);

  assert.ok(existsSync(join(target, 'CLAUDE.md')), 'main() ran: CLAUDE.md scaffolded');
  assert.ok(existsSync(join(target, '.git', 'hooks', 'pre-commit')), 'main() ran: hook installed');
});

// A vendored path in the target that is not a regular file (ADR-0006). Three distinct
// failures, one per code path: `existsSync` is true for a directory, so the read crashes
// with EISDIR naming readFileSync rather than the path; and it is false for a symlink that
// does not resolve, so that path reads as *absent* — reported as missing by --check and
// written straight through by --apply.

test('a vendored path that is a directory is refused by name, not crashed on', () => {
  const { target } = scratchRepo();
  mkdirSync(join(target, 'scripts', 'lint-docs.mjs'), { recursive: true });

  const { actions, problems } = run({ target, apply: true });

  assert.ok(problems > 0);
  assert.deepEqual(statuses(actions, join('scripts', 'lint-docs.mjs')), ['problem']);
  assert.ok(actions.some((a) => a.path.endsWith(join('scripts', 'lint-docs.mjs')) && /directory/.test(a.message)));
});

test('--check reports a vendored symlink that does not resolve, rather than calling it missing', () => {
  const { target } = scratchRepo();
  mkdirSync(join(target, 'docs'), { recursive: true });
  symlinkSync('./gone.md', join(target, 'docs', 'quality-bar.md'));

  const { actions, problems } = run({ target, mode: 'check' });

  assert.ok(problems > 0);
  assert.deepEqual(statuses(actions, join('docs', 'quality-bar.md')), ['problem']);
});

test('an install refuses rather than writing through a symlink that does not resolve', () => {
  const { target } = scratchRepo();
  mkdirSync(join(target, 'docs'), { recursive: true });
  symlinkSync('./gone.md', join(target, 'docs', 'quality-bar.md'));

  const { problems } = run({ target, apply: true });

  assert.ok(problems > 0);
  assert.ok(lstatSync(join(target, 'docs', 'quality-bar.md')).isSymbolicLink(), 'the link is left alone');
  assert.equal(existsSync(join(target, 'docs', 'gone.md')), false, 'nothing was written through it');
});

test('a managed path under a parent that is a file is refused, naming the parent as the problem', () => {
  // Found by the ADR-0017 pass on the refusal above: `throwIfNoEntry: false` suppresses
  // ENOENT and nothing else, so an ancestor that is a file threw a raw ENOTDIR out of the
  // preflight itself — reintroducing, one level up, the stack trace the preflight exists to
  // replace. Pointing at the leaf would send the operator to the wrong file.
  const { target } = scratchRepo();
  writeFileSync(join(target, 'scripts'), 'not a directory\n');

  const { actions, problems } = run({ target, mode: 'check' });

  assert.ok(problems > 0);
  assert.ok(actions.some((a) => a.path.endsWith(join('scripts', 'lint-docs.mjs')) && /parent of it exists as a file/.test(a.message)));
});

test('a managed file that cannot be read is refused by name, not crashed on', { skip: process.getuid?.() === 0 && 'root can read a chmod 000 file' }, () => {
  const { target } = scratchRepo();
  mkdirSync(join(target, 'docs'), { recursive: true });
  writeFileSync(join(target, 'docs', 'quality-bar.md'), 'a local bar\n');
  chmodSync(join(target, 'docs', 'quality-bar.md'), 0o000);

  const { actions, problems } = run({ target, mode: 'check' });

  assert.ok(problems > 0);
  assert.ok(actions.some((a) => a.path.endsWith(join('docs', 'quality-bar.md')) && /unreadable \(EACCES\)/.test(a.message)));
});
