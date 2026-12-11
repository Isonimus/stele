// Tests for the index generator. The index is a generated file (ADR-0001), so the thing
// worth pinning is that it is a faithful, deterministic function of the corpus: active
// decisions listed under their type, superseded ones dropped from the tables but present
// as supersession edges, and --check catching a stale index. A generated file that can
// silently disagree with its source is exactly the drift this project exists to abolish.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { renderIndex } from '../scripts/build-index.mjs';
import { loadDocs } from '../scripts/lint-docs.mjs';
import { VENDORED } from '../scripts/init-method.mjs';

const GENERATOR = fileURLToPath(new URL('../scripts/build-index.mjs', import.meta.url));

/** A throwaway repo holding just the ADR files under test. */
function scratch(files) {
  const root = mkdtempSync(join(tmpdir(), 'index-test-'));
  mkdirSync(join(root, 'adr'), { recursive: true });
  for (const [name, text] of Object.entries(files)) {
    writeFileSync(join(root, 'adr', name), text);
  }
  return root;
}

const fm = (fields) => {
  const f = { supersedes: [], superseded_by: [], ...fields };
  const list = (a) => `[${a.map((x) => `'${x}'`).join(', ')}]`;
  return [
    '---',
    `id: '${f.id}'`,
    `title: ${JSON.stringify(f.title)}`,
    `type: ${f.type}`,
    `status: ${f.status}`,
    'date: 2026-07-20',
    `supersedes: ${list(f.supersedes)}`,
    `superseded_by: ${list(f.superseded_by)}`,
    '---',
    '',
    `# ${f.title}`,
    '',
  ].join('\n');
};

const render = (files) => renderIndex(loadDocs(scratch(files)));

test('active decisions appear under their type heading', () => {
  const text = render({
    '0001-alpha.md': fm({ id: '0001', title: 'Alpha', type: 'architecture', status: 'accepted' }),
    '0002-beta.md': fm({ id: '0002', title: 'Beta', type: 'slice', status: 'accepted' }),
  });
  const arch = text.slice(text.indexOf('## Architecture'), text.indexOf('## Slices'));
  const slices = text.slice(text.indexOf('## Slices'));
  assert.match(arch, /0001 \| Alpha/);
  assert.doesNotMatch(arch, /Beta/);
  assert.match(slices, /0002 \| Beta/);
});

test('a superseded ADR leaves the tables but shows as a supersession edge', () => {
  const text = render({
    '0001-old.md': fm({
      id: '0001', title: 'Old', type: 'slice', status: 'superseded', superseded_by: ['0002'],
    }),
    '0002-new.md': fm({
      id: '0002', title: 'New', type: 'slice', status: 'accepted', supersedes: ['0001'],
    }),
  });
  const tables = text.slice(0, text.indexOf('## Supersession'));
  assert.doesNotMatch(tables, /\| Old \|/); // dropped from the Slices table
  assert.match(tables, /\| New \|/);
  assert.match(text, /- 0001 → 0002 {2}\(New\)/); // present as an edge, named by target
});

test('count header reflects the full corpus, superseded included', () => {
  const text = render({
    '0001-a.md': fm({ id: '0001', title: 'A', type: 'architecture', status: 'accepted' }),
    '0002-b.md': fm({ id: '0002', title: 'B', type: 'slice', status: 'superseded', superseded_by: ['0003'] }),
    '0003-c.md': fm({ id: '0003', title: 'C', type: 'slice', status: 'accepted', supersedes: ['0002'] }),
  });
  assert.match(text, /3 decision\(s\): 1 architecture, 2 slice, 0 batch\./);
});

test('a pipe in a title cannot break the table or the edge line', () => {
  const text = render({
    '0001-a.md': fm({ id: '0001', title: 'One | Two', type: 'slice', status: 'accepted' }),
  });
  assert.match(text, /\| 0001 \| One \\\| Two \| accepted \|/);
});

/**
 * Pipes a markdown table reads as cell separators. A pipe is live when the run of
 * backslashes immediately before it is of even length: each pair is itself one escaped
 * backslash, so an even run leaves the pipe unescaped. Counting is the assertion that
 * matches the defect, because a regex cannot tell `\|` from `\\|` with fixed lookbehind.
 */
function livePipes(line) {
  let live = 0;
  for (let i = 0; i < line.length; i++) {
    if (line[i] !== '|') continue;
    let run = 0;
    for (let j = i - 1; j >= 0 && line[j] === '\\'; j--) run++;
    if (run % 2 === 0) live++;
  }
  return live;
}

test('a backslash before a pipe in a title cannot break the table', () => {
  // Escaping the pipe is not enough on its own: a backslash passed through untouched, with
  // an escaped pipe behind it, renders as one literal backslash followed by a live
  // separator, and the row gains a column. The backslash has to be escaped first.
  const text = render({
    '0001-a.md': fm({ id: '0001', title: 'One \\| Two', type: 'slice', status: 'accepted' }),
  });
  const row = text.split('\n').find((line) => line.startsWith('| 0001 '));
  assert.ok(row, 'the generated tables hold a row for 0001');
  // Four cells, so four separators: the leading pipe, one after the id, one after the
  // title, one closing the row.
  assert.equal(livePipes(row), 4, `row gained a column: ${row}`);
});

test('render is deterministic — same corpus, byte-identical output', () => {
  const files = {
    '0002-b.md': fm({ id: '0002', title: 'B', type: 'slice', status: 'accepted' }),
    '0001-a.md': fm({ id: '0001', title: 'A', type: 'architecture', status: 'accepted' }),
  };
  assert.equal(render(files), render(files));
});

test('an empty corpus renders every section as None, not a crash', () => {
  const text = render({});
  assert.match(text, /0 decision\(s\)/);
  assert.match(text, /## Architecture\s+_None\._/);
  assert.match(text, /## Supersession\s+_None\._/);
});

// Every repo /init-method installs into has the generator at its vendored path, but not
// every one has a package.json: dupin builds with a Makefile, and a header naming
// `npm run index` told it to run a command it does not have. So the command the index
// names must be node on a file the installer vendors, and nothing a manifest provides.
const vendoredPaths = new Set(VENDORED.map(([, to]) => to));

function assertRunnableEverywhere(text, where) {
  const named = text.match(/run `([^`]+)`|with `([^`]+)`/);
  assert.ok(named, `${where} names no command`);
  const command = named[1] ?? named[2];
  const invocation = command.match(/^node (\S+)$/);
  assert.ok(invocation, `${where} names \`${command}\`, which needs more than node`);
  assert.ok(vendoredPaths.has(invocation[1]), `${where} runs ${invocation[1]}, which is not vendored`);
}

test('the index header names a regenerate command every installed repo can run', () => {
  assertRunnableEverywhere(render({}), 'the index header');
});

test('a stale-index failure names a regenerate command every installed repo can run', () => {
  const root = scratch({});
  writeFileSync(join(root, 'adr', 'INDEX.md'), '# ADR Index\n\nstale\n');
  const run = spawnSync(process.execPath, [GENERATOR, '--check', root], { encoding: 'utf8' });
  assert.equal(run.status, 1, 'a stale index must fail --check');
  assertRunnableEverywhere(run.stderr, 'the --check failure');
});
