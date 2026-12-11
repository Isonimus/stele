#!/usr/bin/env node
// The plugin's only code: run the repo's own vendored hook script for one event.
//
//   node run.mjs <hook-name>     e.g. `pre-edit-governs` runs .claude/hooks/pre-edit-governs.mjs
//
// Why a shim and not the scripts themselves (stele:ADR-0032): the hooks import the linter
// relative to their own location, and a plugin copy of them would grade edits with the
// plugin's linter while the pre-commit hook grades commits with the repo's. One checker,
// one rule list (stele:ADR-0027), so the scripts stay vendored and this file passes
// everything through: stdin, stdout, stderr and the exit code, which carry a deny and an
// exit 2 unchanged.

import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

/** The name becomes a path, so only a plain lowercase hook name is a name at all. */
const HOOK_NAME = /^[a-z][a-z-]*$/;

/** Exit 1 is the client's non-blocking error: the operator sees it, the edit is not held. */
const NON_BLOCKING_ERROR = 1;

function main(name) {
  if (!HOOK_NAME.test(name ?? '')) {
    process.stderr.write(`stele plugin: ${JSON.stringify(name)} is not a hook name\n`);
    return NON_BLOCKING_ERROR;
  }
  const root = process.env.CLAUDE_PROJECT_DIR;
  // The client sets this for every plugin hook; without it there is no repo to look in,
  // which is a broken contract, not a repo missing its install, so it must not say so.
  if (!root) throw new Error('CLAUDE_PROJECT_DIR is unset: the client gave this hook no project');

  // Named with `/` for the operator on every platform; `join` below makes it a real path.
  const vendored = `.claude/hooks/${name}.mjs`;
  const script = join(root, vendored);
  if (!existsSync(script)) {
    // Never exit 0 here: a silent 0 would switch the layer off in every repo that is
    // missing its install or is behind the plugin, and nobody would see it go.
    process.stderr.write(`stele plugin: ${vendored} is missing in this repo; `
      + 'run /init-method (or `npx @isonimus/stele . --update --apply`) to vendor it\n');
    return NON_BLOCKING_ERROR;
  }
  const run = spawnSync(process.execPath, [script], { stdio: 'inherit' });
  if (run.error) throw run.error;
  // A script killed by a signal has no status; that is a failure, not a pass. It is not a
  // deny either, even for pre-edit-governs: a hook that holds edits on its own failure can
  // hold them forever, so a broken hook is a visible error the edit gets past, the same
  // choice that hook makes when it cannot record delivery (stele:ADR-0030).
  return run.status ?? NON_BLOCKING_ERROR;
}

process.exit(main(process.argv[2]));
