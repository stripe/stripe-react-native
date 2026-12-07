#!/usr/bin/env node
// `yarn test:package-types`. attw packs the package, which reads lib/module.
// Build that output first when it is missing. A tree that already has it
// skips this build; npm pack still runs the package prepare script.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { repoRoot } from './checks/config.mjs';
import { moduleOutputPresent } from './checks/module-output.mjs';
import { run } from './checks/run.mjs';

const ROOT_PACKAGE = { dir: '.' };

export function runPackageTypes({
  root = repoRoot,
  packages = [ROOT_PACKAGE],
  outputPresent = () => moduleOutputPresent(root, packages),
  build = () => run('yarn', ['build'], { cwd: root }),
  check = () => run('attw', ['--pack', '.'], { cwd: root }),
} = {}) {
  if (!outputPresent()) {
    const status = build();
    if (status !== 0) return status;
  }
  return check();
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  process.exitCode = runPackageTypes();
}
