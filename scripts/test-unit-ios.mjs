#!/usr/bin/env node
// xcodebuild test for ReactTestAppTests with coverage written to
// coverage/ios/unit.xcresult. Debug builds of the Stripe pods compile through
// scripts/ios-unit-coverage-clang.sh (see example/ios/Podfile).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..'
);

const SIMULATOR_ID =
  /^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$/;

export function iosUnitArgs(env = process.env) {
  const destination = env.IOS_SIMULATOR || 'iPhone 18 Pro Max';
  const specifier = SIMULATOR_ID.test(destination)
    ? `id=${destination}`
    : `name=${destination}`;
  const args = [
    'test',
    '-workspace',
    'example/ios/example.xcworkspace',
    '-destination',
    `platform=iOS Simulator,${specifier}`,
    '-scheme',
    'ReactTestApp',
    '-only-testing:ReactTestAppTests',
    '-enableCodeCoverage',
    'YES',
    '-resultBundlePath',
    'coverage/ios/unit.xcresult',
  ];
  if (env.DERIVED_DATA_PATH) {
    args.push('-derivedDataPath', env.DERIVED_DATA_PATH);
  }
  return args;
}

function main() {
  fs.rmSync(path.join(repoRoot, 'coverage/ios/unit.xcresult'), {
    recursive: true,
    force: true,
  });
  fs.mkdirSync(path.join(repoRoot, 'coverage/ios'), { recursive: true });
  const result = spawnSync('xcodebuild', iosUnitArgs(), {
    cwd: repoRoot,
    stdio: 'inherit',
  });
  process.exit(result.status ?? 1);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main();
}
