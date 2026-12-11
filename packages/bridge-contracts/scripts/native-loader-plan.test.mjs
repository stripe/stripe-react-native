import assert from 'node:assert/strict';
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
  withHostLinkPatch,
} from './test-bridge.mjs';

function assertBridgeDerivedDataPath(derived) {
  const root = path.join(os.homedir(), 'Library/Developer/Xcode/DerivedData');
  assert.equal(path.dirname(derived), root);
  const name = path.basename(derived);
  const repoName = path.basename(fs.realpathSync(repoRoot));
  assert.equal(name.startsWith('stripe-rn-bridge-src-'), true);
  assert.equal(name.includes(repoName), true);
  assert.match(name, /-[0-9a-f]{12}$/);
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

const ROOT_TASK = ':stripe_stripe-react-native:testDebugUnitTest';
const ISSUING_TASK = ':stripe_react-native-issuing:testDebugUnitTest';
const ONRAMP_TASK = ':stripe_react-native-onramp:testDebugUnitTest';
const BRIDGE_FILTER = ['--tests', 'com.reactnativestripesdk.bridgecontracts.*'];

function gradleTasks(args) {
  return args.filter((arg) => arg.startsWith(':'));
}

function assertEachTaskFiltered(args) {
  for (const task of gradleTasks(args)) {
    const index = args.indexOf(task);
    assert.deepEqual(args.slice(index + 1, index + 3), BRIDGE_FILTER, task);
  }
}

test('without package android projects only the root unit task runs, filtered', () => {
  const asked = [];
  const { args } = nativeLoaderPlan(null, (relative) => {
    asked.push(relative);
    return false;
  }).android;
  assert.deepEqual(asked, [
    'packages/onramp/ios',
    'packages/issuing/android',
    'packages/onramp/android',
  ]);
  assert.deepEqual(gradleTasks(args), [ROOT_TASK]);
  assert.deepEqual(args.slice(-3), [ROOT_TASK, ...BRIDGE_FILTER]);
  assertEachTaskFiltered(args);
});

test('with packages/issuing/android each unit task gets its own bridge filter', () => {
  const { args } = nativeLoaderPlan(['issuing'], () => true).android;
  assert.deepEqual(gradleTasks(args), [ROOT_TASK, ISSUING_TASK]);
  const root = args.indexOf(ROOT_TASK);
  assert.deepEqual(args.slice(root, root + 6), [
    ROOT_TASK,
    ...BRIDGE_FILTER,
    ISSUING_TASK,
    ...BRIDGE_FILTER,
  ]);
  assertEachTaskFiltered(args);
  assert.equal(args.at(-1), '-PbridgeContracts.families=issuing');
});

test('the default existence check reads packages/issuing/android in this repo', () => {
  const present = fs.existsSync(
    path.join(repoRoot, 'packages/issuing/android')
  );
  const { args } = nativeLoaderPlan(null).android;
  assert.equal(args.includes(ISSUING_TASK), present);
  assertEachTaskFiltered(args);
});

function existsOnly(...present) {
  return (relative) => present.includes(relative);
}

test('with issuing and onramp android projects each unit task gets its own bridge filter', () => {
  const { args } = nativeLoaderPlan(
    null,
    existsOnly('packages/issuing/android', 'packages/onramp/android')
  ).android;
  assert.deepEqual(gradleTasks(args), [ROOT_TASK, ISSUING_TASK, ONRAMP_TASK]);
  assertEachTaskFiltered(args);
});

test('the onramp unit task runs only for families that hold onramp fixtures', () => {
  const exists = existsOnly('packages/onramp/android');
  const tasksFor = (families) =>
    gradleTasks(nativeLoaderPlan(families, exists).android.args);
  assert.deepEqual(tasksFor(['onramp']), [ROOT_TASK, ONRAMP_TASK]);
  assert.deepEqual(tasksFor(['core']), [ROOT_TASK, ONRAMP_TASK]);
  assert.deepEqual(tasksFor(['payment-sheet', 'embedded']), [ROOT_TASK]);
  assert.deepEqual(tasksFor([]), [ROOT_TASK, ONRAMP_TASK]);
});

const ROOT_IOS_TESTS = '-only-testing:ReactTestAppTests/BridgeContractTests';
const ONRAMP_IOS_TESTS =
  '-only-testing:ReactTestAppTests/OnrampBridgeContractTests';

function iosTestClasses(args) {
  return args.filter((arg) => arg.startsWith('-only-testing:'));
}

test('without the onramp ios package only the root XCTest class runs', () => {
  const args = nativeLoaderPlan(null, existsOnly()).ios.args;
  assert.deepEqual(iosTestClasses(args), [ROOT_IOS_TESTS]);
});

test('the onramp XCTest class runs only for families that hold onramp fixtures', () => {
  const exists = existsOnly('packages/onramp/ios');
  const classesFor = (families) =>
    iosTestClasses(nativeLoaderPlan(families, exists).ios.args);
  assert.deepEqual(classesFor(null), [ROOT_IOS_TESTS, ONRAMP_IOS_TESTS]);
  assert.deepEqual(classesFor([]), [ROOT_IOS_TESTS, ONRAMP_IOS_TESTS]);
  assert.deepEqual(classesFor(['onramp']), [ROOT_IOS_TESTS, ONRAMP_IOS_TESTS]);
  assert.deepEqual(classesFor(['core']), [ROOT_IOS_TESTS, ONRAMP_IOS_TESTS]);
  assert.deepEqual(classesFor(['payment-sheet', 'embedded']), [ROOT_IOS_TESTS]);
});

test('the onramp android project does not select the onramp XCTest class', () => {
  const args = nativeLoaderPlan(null, existsOnly('packages/onramp/android')).ios
    .args;
  assert.deepEqual(iosTestClasses(args), [ROOT_IOS_TESTS]);
});

test('the default existence check reads the onramp ios package in this repo', () => {
  assert.equal(
    iosTestClasses(nativeLoaderPlan(null).ios.args).includes(ONRAMP_IOS_TESTS),
    fs.existsSync(path.join(repoRoot, 'packages/onramp/ios'))
  );
});

test('the default existence check reads packages/onramp/android in this repo', () => {
  const present = fs.existsSync(path.join(repoRoot, 'packages/onramp/android'));
  const { args } = nativeLoaderPlan(null).android;
  assert.equal(args.includes(ONRAMP_TASK), present);
  assertEachTaskFiltered(args);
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
  assertBridgeDerivedDataPath(derived);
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
  assert.equal(
    cflags.split(' -I$(PODS_CONFIGURATION_BUILD_DIR)/').length - 1,
    11
  );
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
    derived
  );
  assert.equal(
    patched.includes('"$(PODS_CONFIGURATION_BUILD_DIR)/React-Core"'),
    true
  );
  assert.equal(patched.includes(`-F"${derived}/link-frameworks"`), true);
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

test('withHostLinkPatch restores xcconfig and Podfile.lock bytes when runLoader throws', () => {
  const iosDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-host-patch-'));
  try {
    const support = path.join(
      iosDir,
      'Pods',
      'Target Support Files',
      'ReactNativeHost'
    );
    fs.mkdirSync(support, { recursive: true });
    const debugPath = path.join(support, 'ReactNativeHost.debug.xcconfig');
    const releasePath = path.join(support, 'ReactNativeHost.release.xcconfig');
    const podLock = path.join(iosDir, 'Podfile.lock');
    const manifest = path.join(iosDir, 'Pods', 'Manifest.lock');
    const debugText = [
      'FRAMEWORK_SEARCH_PATHS = $(inherited) "$(PODS_ROOT)/React-Core-prebuilt"',
      'OTHER_LDFLAGS = $(inherited) -framework "hermes"',
      '',
    ].join('\n');
    const releaseText = [
      'FRAMEWORK_SEARCH_PATHS = $(inherited)',
      'OTHER_LDFLAGS = $(inherited)',
      '',
    ].join('\n');
    const podText = 'PODFILE-BEFORE\n';
    const manifestText = 'MANIFEST-DURING\n';
    fs.writeFileSync(debugPath, debugText);
    fs.writeFileSync(releasePath, releaseText);
    fs.writeFileSync(podLock, podText);
    fs.writeFileSync(manifest, manifestText);
    const debugBefore = fs.readFileSync(debugPath);
    const releaseBefore = fs.readFileSync(releasePath);
    const podBefore = fs.readFileSync(podLock);
    const manifestBytes = fs.readFileSync(manifest);
    const derived = path.join(iosDir, 'derived');
    let sawDebugPatch = false;
    let sawReleasePatch = false;
    let sawPodSwap = false;
    assert.throws(
      () =>
        withHostLinkPatch(
          derived,
          () => {
            const debugNow = fs.readFileSync(debugPath);
            const releaseNow = fs.readFileSync(releasePath);
            const podNow = fs.readFileSync(podLock);
            sawDebugPatch =
              !debugNow.equals(debugBefore) &&
              debugNow.includes(`-F"${derived}/link-frameworks"`);
            sawReleasePatch =
              !releaseNow.equals(releaseBefore) &&
              releaseNow.includes(`-F"${derived}/link-frameworks"`);
            sawPodSwap =
              podNow.equals(manifestBytes) && !podNow.equals(podBefore);
            throw new Error('loader-stopped');
          },
          iosDir
        ),
      (err) => err instanceof Error && err.message === 'loader-stopped'
    );
    assert.equal(sawDebugPatch, true);
    assert.equal(sawReleasePatch, true);
    assert.equal(sawPodSwap, true);
    assert.equal(fs.readFileSync(debugPath).equals(debugBefore), true);
    assert.equal(fs.readFileSync(releasePath).equals(releaseBefore), true);
    assert.equal(fs.readFileSync(podLock).equals(podBefore), true);
  } finally {
    fs.rmSync(iosDir, { recursive: true, force: true });
  }
});
