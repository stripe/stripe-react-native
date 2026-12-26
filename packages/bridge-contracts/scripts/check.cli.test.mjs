import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { packageDir, repoRoot } from './lib.mjs';

const check = path.join(packageDir, 'scripts/check.mjs');

function runCheck(args) {
  return spawnSync(process.execPath, [check, ...args], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
}

function withTempFixtures(mutate) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-cli-'));
  try {
    fs.cpSync(path.join(packageDir, 'fixtures'), dir, { recursive: true });
    mutate(dir);
    return runCheck([`--fixtures-dir=${dir}`]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('--families=core prints the core family and omits payment-sheet', () => {
  const result = runCheck(['--families=core']);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /^\s+core\s/m);
  assert.doesNotMatch(result.stdout, /payment-sheet/);
});

test('a drifted fixture makes check.mjs exit non-zero', () => {
  const result = withTempFixtures((dir) => {
    fs.writeFileSync(
      path.join(dir, 'core/initialise.cli-canary.json'),
      `${JSON.stringify(
        {
          method: 'StripeSdk.initialise',
          covers: {},
          input: {
            params: {
              publishableKey: 'pk_test_bridge_contracts',
              appInfo: {
                name: '@stripe/stripe-react-native',
                url: 'https://github.com/stripe/stripe-react-native',
                version: '0.0.0-fixture',
              },
            },
          },
          expect: { shared: { result: true } },
        },
        null,
        2
      )}\n`
    );
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /unknown top-level key "covers"/);
});

test('invalid JSON makes check.mjs exit non-zero', () => {
  const result = withTempFixtures((dir) => {
    fs.writeFileSync(
      path.join(dir, 'core/initialise.cli-invalid.json'),
      '{ not json\n'
    );
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /invalid JSON:/);
});
