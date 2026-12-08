import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { repoRoot } from './lib.mjs';
import {
  main,
  nativeLoaderPlan,
  parseBridgeArgs,
  patchHostXcconfig,
} from './test-bridge.mjs';

function bridgeDerivedDataPath() {
  const real = fs.realpathSync(repoRoot);
  const digest = createHash('sha256').update(real).digest('hex').slice(0, 12);
  return path.join(
    os.homedir(),
    'Library/Developer/Xcode/DerivedData',
    `stripe-rn-bridge-src-${path.basename(real)}-${digest}`
  );
}

function withDerivedDataPath(value, fn) {
  const previous = process.env.DERIVED_DATA_PATH;
  if (value === undefined) delete process.env.DERIVED_DATA_PATH;
  else process.env.DERIVED_DATA_PATH = value;
  try {
    return fn();
  } finally {
    if (previous === undefined) delete process.env.DERIVED_DATA_PATH;
    else process.env.DERIVED_DATA_PATH = previous;
  }
}

test('parseBridgeArgs reads --only and --families', () => {
  assert.deepEqual(
    parseBridgeArgs([
      'node',
      'test-bridge.mjs',
      '--only=ios,android',
      '--families=payment-sheet,embedded',
    ]),
    {
      selected: ['ios', 'android'],
      unknown: [],
      families: ['payment-sheet', 'embedded'],
    }
  );
  assert.deepEqual(parseBridgeArgs(['node', 'test-bridge.mjs']), {
    selected: ['js', 'ios', 'android'],
    unknown: [],
    families: null,
  });
  assert.deepEqual(
    parseBridgeArgs(['node', 'test-bridge.mjs', '--only=js,nope']).unknown,
    ['nope']
  );
});

function rejectMain(argv) {
  const errors = [];
  const exit = process.exit;
  const error = console.error;
  process.exit = (code) => {
    const thrown = new Error('exit');
    thrown.code = code;
    throw thrown;
  };
  console.error = (line) => errors.push(String(line));
  try {
    assert.throws(
      () => main(argv),
      (thrown) => thrown.code === 2
    );
  } finally {
    process.exit = exit;
    console.error = error;
  }
  return errors.join('\n');
}

test('main rejects an unknown step and an unknown family before any loader', () => {
  assert.match(
    rejectMain(['node', 'test-bridge.mjs', '--only=nope']),
    /Unknown step\(s\): nope/
  );
  assert.match(
    rejectMain([
      'node',
      'test-bridge.mjs',
      '--only=ios',
      '--families=not-a-family',
    ]),
    /Unknown fixture family "not-a-family"/
  );
});

test('native loaders receive a family filter only when one is set', () => {
  const families = ['payment-sheet', 'embedded'];
  const filtered = nativeLoaderPlan(families);
  assert.equal(
    filtered.ios.env.TEST_RUNNER_BRIDGE_FIXTURE_FAMILIES,
    'payment-sheet,embedded'
  );
  assert.equal(
    filtered.android.args.includes(
      '-PbridgeContracts.families=payment-sheet,embedded'
    ),
    true
  );
  const all = nativeLoaderPlan(null);
  assert.equal(all.ios.args.includes('-derivedDataPath'), true);
  assert.deepEqual(all.ios.env, {});
  assert.equal(
    all.android.args.some((arg) =>
      arg.startsWith('-PbridgeContracts.families=')
    ),
    false
  );
  assert.deepEqual(nativeLoaderPlan([]), all);
});

test('iOS loader uses bridge DerivedData and the source React-Core framework flag', () => {
  const plan = withDerivedDataPath(undefined, () => nativeLoaderPlan(null));
  const derivedIndex = plan.ios.args.indexOf('-derivedDataPath');
  assert.notEqual(derivedIndex, -1);
  const derived = plan.ios.args[derivedIndex + 1];
  assert.equal(derived, bridgeDerivedDataPath());
  assert.equal(derived.includes('ios-unit-src'), false);
  const cflags = plan.ios.args.find((arg) => arg.startsWith('OTHER_CFLAGS='));
  assert.equal(cflags.startsWith('OTHER_CFLAGS=$(inherited) '), true);
  assert.equal(cflags.split(' -F').length - 1, 26);
  assert.equal(
    cflags.includes(
      '-I$(PODS_CONFIGURATION_BUILD_DIR)/React-utils/React_utils.framework/Headers'
    ),
    true
  );
  assert.equal(cflags.split(' -I$(PODS_CONFIGURATION_BUILD_DIR)/').length - 1, 11);
  for (const product of [
    'React-Core',
    'RCTDeprecation',
    'Yoga',
    'React-RCTAppDelegate',
  ]) {
    assert.equal(
      cflags.includes(`-F$(PODS_CONFIGURATION_BUILD_DIR)/${product}`),
      true,
      product
    );
  }
  assert.equal(
    plan.ios.args.some((arg) => arg.startsWith('OTHER_LDFLAGS=')),
    false
  );
  const patched = patchHostXcconfig(
    [
      'FRAMEWORK_SEARCH_PATHS = $(inherited) "$(PODS_ROOT)/React-Core-prebuilt"',
      'OTHER_LDFLAGS = $(inherited) -framework "hermes"',
    ].join('\n'),
    bridgeDerivedDataPath()
  );
  assert.equal(
    patched.includes('"$(PODS_CONFIGURATION_BUILD_DIR)/React-Core"'),
    true
  );
  assert.equal(
    patched.includes(`-F"${bridgeDerivedDataPath()}/link-frameworks"`),
    true
  );
  assert.equal(patched.includes('-framework "RCTFabric"'), true);
  assert.equal(patched.includes('-framework "hermesvm"'), true);
  assert.equal(patched.includes('-framework "hermes"'), true);
  assert.equal(
    plan.ios.args.some((arg) => arg.startsWith('FRAMEWORK_SEARCH_PATHS=')),
    false
  );

  const overridden = withDerivedDataPath('/tmp/custom-derived', () =>
    nativeLoaderPlan(null)
  );
  const overrideIndex = overridden.ios.args.indexOf('-derivedDataPath');
  assert.equal(overridden.ios.args[overrideIndex + 1], '/tmp/custom-derived');
  assert.equal(
    overridden.ios.args.find((arg) => arg.startsWith('OTHER_CFLAGS=')),
    cflags
  );
});
