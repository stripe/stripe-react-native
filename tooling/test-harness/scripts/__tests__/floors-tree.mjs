import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FLOORS_PATH } from '../jest-coverage-lib.mjs';

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../..'
);

// A tree holding only coverage-floors.json; `git show <tree>:<path>` reads it
// like a base ref without touching the work tree or any branch.
export function floorsTree(floors) {
  const git = (args, options = {}) =>
    execFileSync('git', args, {
      cwd: repoRoot,
      encoding: 'utf8',
      ...options,
    }).trim();
  const blob = git(['hash-object', '-w', '--stdin'], {
    input: JSON.stringify(floors),
  });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'floors-index-'));
  try {
    const env = { ...process.env, GIT_INDEX_FILE: path.join(dir, 'index') };
    git(
      ['update-index', '--add', '--cacheinfo', `100644,${blob},${FLOORS_PATH}`],
      { env }
    );
    return git(['write-tree'], { env });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
