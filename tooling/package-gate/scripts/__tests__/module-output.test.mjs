import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
  moduleOutputDir,
  moduleOutputPresent,
} from '../checks/module-output.mjs';
import { runPackageTypes } from '../package-types.mjs';

test('module output is lib/module only for that entry point', () => {
  assert.equal(moduleOutputDir('lib/module/index'), 'lib/module');
  assert.equal(moduleOutputDir('./lib/module/index'), 'lib/module');
  assert.equal(moduleOutputDir('src/index.ts'), null);
  assert.equal(moduleOutputDir(undefined), null);
});

test('a package whose module entry is missing is not present', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'module-output-'));
  const pkgDir = path.join(root, 'pkg');
  fs.mkdirSync(pkgDir);
  fs.writeFileSync(
    path.join(pkgDir, 'package.json'),
    JSON.stringify({ module: 'lib/module/index' })
  );
  assert.equal(moduleOutputPresent(root, [{ dir: 'pkg' }]), false);
  fs.mkdirSync(path.join(pkgDir, 'lib/module'), { recursive: true });
  assert.equal(moduleOutputPresent(root, [{ dir: 'pkg' }]), true);
  fs.writeFileSync(
    path.join(pkgDir, 'package.json'),
    JSON.stringify({ main: 'src/index.ts' })
  );
  fs.rmSync(path.join(pkgDir, 'lib'), { recursive: true });
  assert.equal(moduleOutputPresent(root, [{ dir: 'pkg' }]), true);
});

test('package types builds before attw when lib/module is missing', () => {
  const calls = [];
  const status = runPackageTypes({
    outputPresent: () => false,
    build: () => {
      calls.push('build');
      return 0;
    },
    check: () => {
      calls.push('attw');
      return 0;
    },
  });
  assert.equal(status, 0);
  assert.deepEqual(calls, ['build', 'attw']);
});

test('package types skips a second build when lib/module exists and stops when the build fails', () => {
  const skipped = [];
  assert.equal(
    runPackageTypes({
      outputPresent: () => true,
      build: () => {
        throw new Error('build should not run');
      },
      check: () => {
        skipped.push('attw');
        return 0;
      },
    }),
    0
  );
  assert.deepEqual(skipped, ['attw']);

  assert.equal(
    runPackageTypes({
      outputPresent: () => false,
      build: () => 1,
      check: () => {
        throw new Error('attw should not run');
      },
    }),
    1
  );
});
