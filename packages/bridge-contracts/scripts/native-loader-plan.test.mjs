import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fixturesDir, repoRoot } from './lib.mjs';
import {
  main,
  nativeLoaderPlan,
  parseBridgeArgs,
  patchHostXcconfig,
  runsFinancialConnections,
  withHostLinkPatch,
} from './test-bridge.mjs';

function assertBridgeDerivedDataPath(derived) {
  const root = path.join(
    os.homedir(),
    'Library/Developer/Xcode/DerivedData'
  );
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
const FINANCIAL_CONNECTIONS_TASK =
  ':stripe_react-native-financial-connections:testDebugUnitTest';
const BRIDGE_FILTER = ['--tests', 'com.reactnativestripesdk.bridgecontracts.*'];
const FINANCIAL_CONNECTIONS_FILTER = [
  '--tests',
  'com.reactnativestripe.financialconnections.FinancialConnectionsBridgeContractTest',
];

function gradleTasks(args) {
  return args.filter((arg) => arg.startsWith(':'));
}

function assertEachTaskFiltered(args) {
  for (const task of gradleTasks(args)) {
    const index = args.indexOf(task);
    const filter =
      task === FINANCIAL_CONNECTIONS_TASK
        ? FINANCIAL_CONNECTIONS_FILTER
        : BRIDGE_FILTER;
    assert.deepEqual(args.slice(index + 1, index + 3), filter, task);
  }
}

test('without packages/issuing/android only the root and financial-connections unit tasks run, filtered', () => {
  const asked = [];
  const { args } = nativeLoaderPlan(null, (relative) => {
    asked.push(relative);
    return false;
  }).android;
  assert.deepEqual(asked, ['packages/issuing/android']);
  assert.deepEqual(gradleTasks(args), [ROOT_TASK, FINANCIAL_CONNECTIONS_TASK]);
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

const FINANCIAL_CONNECTIONS_ONLY_TESTING =
  '-only-testing:ReactTestAppTests/FinancialConnectionsBridgeContractTests';
const UMBRELLA_ONLY_TESTING =
  '-only-testing:ReactTestAppTests/BridgeContractTests';
const FINANCIAL_CONNECTIONS_TEST =
  'com.reactnativestripe.financialconnections.FinancialConnectionsBridgeContractTest';

function assertFinancialConnectionsTask(args, expected) {
  assert.equal(args.includes(FINANCIAL_CONNECTIONS_TASK), expected);
  assert.equal(args.includes(FINANCIAL_CONNECTIONS_TEST), expected);
  assert.equal(
    args.includes(`-PbridgeContracts.fixturesDir=${fixturesDir}`),
    expected
  );
  assertEachTaskFiltered(args);
}

test('financial-connections bridge loader runs the package tests in the same Gradle invocation', () => {
  const only = nativeLoaderPlan(['financial-connections'], () => false);
  assert.deepEqual(
    only.ios.args.filter((arg) => arg.startsWith('-only-testing:')),
    [UMBRELLA_ONLY_TESTING, FINANCIAL_CONNECTIONS_ONLY_TESTING]
  );
  assert.deepEqual(gradleTasks(only.android.args), [
    ROOT_TASK,
    FINANCIAL_CONNECTIONS_TASK,
  ]);
  assert.equal(only.android.args.filter((arg) => arg === '--tests').length, 2);
  assertFinancialConnectionsTask(only.android.args, true);
  assert.equal(
    only.android.args.at(-1),
    '-PbridgeContracts.families=financial-connections'
  );
  assert.deepEqual(Object.keys(only.android), ['args']);

  const all = nativeLoaderPlan(null);
  assert.equal(all.ios.args.includes(UMBRELLA_ONLY_TESTING), true);
  assert.equal(all.ios.args.includes(FINANCIAL_CONNECTIONS_ONLY_TESTING), true);
  assertFinancialConnectionsTask(all.android.args, true);

  const other = nativeLoaderPlan(['payment-sheet']);
  assert.deepEqual(
    other.ios.args.filter((arg) => arg.startsWith('-only-testing:')),
    [UMBRELLA_ONLY_TESTING]
  );
  assertFinancialConnectionsTask(other.android.args, false);

  const mixed = nativeLoaderPlan(['payment-sheet', 'financial-connections']);
  assert.deepEqual(
    mixed.ios.args.filter((arg) => arg.startsWith('-only-testing:')),
    [UMBRELLA_ONLY_TESTING, FINANCIAL_CONNECTIONS_ONLY_TESTING]
  );
  assertFinancialConnectionsTask(mixed.android.args, true);
});

test('a family holding StripeFinancialConnections fixtures selects the package loader', () => {
  assert.equal(runsFinancialConnections(['payments-confirm']), true);
  assert.equal(runsFinancialConnections(['payment-sheet']), false);
  assert.equal(runsFinancialConnections(null), true);
  assert.equal(runsFinancialConnections([]), true);
  const confirm = nativeLoaderPlan(['payments-confirm']);
  assert.deepEqual(
    confirm.ios.args.filter((arg) => arg.startsWith('-only-testing:')),
    [UMBRELLA_ONLY_TESTING, FINANCIAL_CONNECTIONS_ONLY_TESTING]
  );
  assertFinancialConnectionsTask(confirm.android.args, true);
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
    derived
  );
  assert.equal(
    patched.includes('"$(PODS_CONFIGURATION_BUILD_DIR)/React-Core"'),
    true
  );
  assert.equal(
    patched.includes(`-F"${derived}/link-frameworks"`),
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
