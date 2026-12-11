// Regression tests for the plugin that delivers the hook layer (stele:ADR-0032). Run: node --test
//
// The plugin judges nothing: it wires events to a shim that runs the repo's own vendored
// hook script. So what is worth pinning is that the shim is transparent when the script is
// there, loud when it is not, and that the plugin can never name a script the installer
// does not vendor or carry a version the package does not.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { PLUGIN_ID, VENDORED } from '../scripts/init-method.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const SHIM = join(ROOT, 'plugin', 'hooks', 'run.mjs');
const readJson = (path) => JSON.parse(readFileSync(join(ROOT, path), 'utf8'));

/** A project whose `.claude/hooks/echo.mjs` echoes its stdin to stdout, writes a marker to
 *  stderr and exits with the code the payload asks for, so one run shows every channel. */
function project() {
  const root = mkdtempSync(join(tmpdir(), 'plugin-shim-'));
  mkdirSync(join(root, '.claude', 'hooks'), { recursive: true });
  writeFileSync(join(root, '.claude', 'hooks', 'echo.mjs'), [
    "let input = '';",
    "process.stdin.on('data', (chunk) => { input += chunk; }).on('end', () => {",
    '  process.stdout.write(input);',
    "  process.stderr.write('stderr-from-script');",
    '  process.exit(JSON.parse(input).exitWith);',
    '});',
  ].join('\n'));
  process.on('exit', () => rmSync(root, { recursive: true, force: true }));
  return root;
}

const shim = (args, { projectDir, input = '{}' }) => {
  const env = { ...process.env };
  delete env.CLAUDE_PROJECT_DIR;
  if (projectDir) env.CLAUDE_PROJECT_DIR = projectDir;
  return spawnSync(process.execPath, [SHIM, ...args], { input, env, encoding: 'utf8' });
};

// --- the shim ---------------------------------------------------------------

test('the shim passes stdin, stdout, stderr and a deny through unchanged', () => {
  const deny = JSON.stringify({
    exitWith: 0,
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny' },
  });
  const run = shim(['echo'], { projectDir: project(), input: deny });

  assert.equal(run.status, 0);
  assert.equal(run.stdout, deny);
  assert.equal(run.stderr, 'stderr-from-script');
});

test('the shim keeps exit 2, the only code whose stderr reaches the model', () => {
  const run = shim(['echo'], { projectDir: project(), input: '{"exitWith":2}' });
  assert.equal(run.status, 2);
});

test('a missing script is a loud exit 1 naming /init-method, never a silent 0', () => {
  const run = shim(['session-digest'], { projectDir: project() });

  assert.equal(run.status, 1);
  assert.match(run.stderr, /\.claude\/hooks\/session-digest\.mjs/);
  assert.match(run.stderr, /\/init-method/);
});

test('a name that is not a plain hook name runs nothing', () => {
  const root = project();
  for (const name of ['../hooks/echo', 'echo.mjs', '', 'Echo']) {
    const run = shim([name], { projectDir: root, input: '{"exitWith":0}' });
    assert.equal(run.status, 1, `name ${JSON.stringify(name)}`);
    assert.equal(run.stdout, '', `name ${JSON.stringify(name)} ran something`);
  }
});

test('an unset CLAUDE_PROJECT_DIR is a broken contract, not an absent install', () => {
  const run = shim(['echo'], {});
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /CLAUDE_PROJECT_DIR/);
  assert.doesNotMatch(run.stderr, /\/init-method/);
});

// --- the plugin and the installer agree ---------------------------------------

test('every hook the plugin wires names a script the installer vendors', () => {
  const vendored = new Set(VENDORED.map(([dest]) => dest));
  const { hooks } = readJson('plugin/hooks/hooks.json');
  const named = Object.values(hooks).flat().flatMap((entry) => entry.hooks)
    .map(({ command }) => command.match(/run\.mjs" ([a-z-]+)$/)?.[1]);

  assert.ok(named.length >= 4, 'the plugin wires the four entries the layer needs');
  for (const name of named) {
    assert.ok(name, 'every command invokes the shim with a name');
    assert.ok(vendored.has(`.claude/hooks/${name}.mjs`), `${name} is not vendored`);
  }
});

test('the plugin carries the package version, so a release moves every cached copy', () => {
  assert.equal(readJson('plugin/.claude-plugin/plugin.json').version, readJson('package.json').version);
});

test('the install id the installer prints names the marketplace and plugin that exist', () => {
  const marketplace = readJson('.claude-plugin/marketplace.json');
  const [plugin, market] = PLUGIN_ID.split('@');

  assert.equal(market, marketplace.name);
  assert.deepEqual(marketplace.plugins.map((p) => [p.name, p.source]), [[plugin, './plugin']]);
  assert.equal(readJson('plugin/.claude-plugin/plugin.json').name, plugin);
});
