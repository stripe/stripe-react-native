import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { repoRoot } from '../checks/config.mjs';

const testExpoScript = path.join(repoRoot, 'scripts/test-expo-project');
const tarballName = 'stripe-react-native-test-peer-floor-0.0.0.tgz';

function makeStubBin(npxLogFile) {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'expo-peer-bin-'));
  fs.writeFileSync(
    path.join(bin, 'npm'),
    `#!/bin/bash
set -euo pipefail
if [[ "\${1:-}" == pack ]]; then
  echo '${tarballName}'
  exit 0
fi
echo "unexpected npm call: $*" >&2
exit 1
`,
    { mode: 0o755 }
  );
  fs.writeFileSync(
    path.join(bin, 'npx'),
    `#!/bin/bash
printf '%s\\n' "$@" >> '${npxLogFile}'
exit 1
`,
    { mode: 0o755 }
  );
  return bin;
}

function runTestExpoProject(sdkVersion, npxLogFile) {
  const bin = makeStubBin(npxLogFile);
  const env = {
    ...process.env,
    PATH: `${bin}${path.delimiter}${process.env.PATH ?? ''}`,
  };
  const result = spawnSync(
    testExpoScript,
    ['--sdk-version', sdkVersion, '--platforms', 'android'],
    { cwd: repoRoot, env, encoding: 'utf8' }
  );
  fs.rmSync(bin, { recursive: true, force: true });
  return result;
}

function npxArgvLines(npxLogFile) {
  if (!fs.existsSync(npxLogFile)) return [];
  return fs
    .readFileSync(npxLogFile, 'utf8')
    .trim()
    .split('\n')
    .filter(Boolean);
}

test('below-floor --sdk-version is lifted and create-expo-app gets default@58', () => {
  const npxLog = path.join(os.tmpdir(), `npx-log-${process.pid}-${Date.now()}.txt`);
  try {
    const result = runTestExpoProject('54', npxLog);
    const combined = `${result.stdout}${result.stderr}`;
    assert.match(
      combined,
      /Notice: requested Expo SDK 54 is below the peer floor \(SDK 58\+ \/ RN 0\.87\+\); lifting to 58\./
    );
    assert.match(combined, /Creating Expo project \(StripeExpoTest\) targeting SDK 58/);
    assert.notEqual(result.status, 0, 'script should fail once stub npx exits');
    const argv = npxArgvLines(npxLog);
    assert.ok(
      argv.some((line) => line.includes('create-expo-app@')),
      `expected create-expo-app in npx log, got: ${JSON.stringify(argv)}`
    );
    assert.ok(
      argv.some((line) => line.includes('default@58')),
      `expected default@58 template in npx log, got: ${JSON.stringify(argv)}`
    );
  } finally {
    fs.rmSync(npxLog, { force: true });
    fs.rmSync(path.join(repoRoot, tarballName), { force: true });
  }
});

test('--sdk-version 58 does not print a peer-floor lift notice', () => {
  const npxLog = path.join(os.tmpdir(), `npx-log-58-${process.pid}-${Date.now()}.txt`);
  try {
    const result = runTestExpoProject('58', npxLog);
    const combined = `${result.stdout}${result.stderr}`;
    assert.doesNotMatch(combined, /Notice: requested Expo SDK .* below the peer floor/);
    assert.match(combined, /Creating Expo project \(StripeExpoTest\) targeting SDK 58/);
    const argv = npxArgvLines(npxLog);
    assert.ok(
      argv.some((line) => line.includes('default@58')),
      `expected default@58 template in npx log, got: ${JSON.stringify(argv)}`
    );
  } finally {
    fs.rmSync(npxLog, { force: true });
    fs.rmSync(path.join(repoRoot, tarballName), { force: true });
  }
});