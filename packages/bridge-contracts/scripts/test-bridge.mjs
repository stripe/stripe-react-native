#!/usr/bin/env node
// Runs the bridge contract tier: the fixture checks, the Jest contract test,
// and the XCTest and Robolectric fixture loaders.
//
//   yarn test:bridge                  everything
//   yarn test:bridge --only=js        checks and Jest only (no native builds)
//   yarn test:bridge --only=ios,android
//   yarn test:bridge --only=ios --families=payment-sheet,embedded
//
// iOS needs `yarn pods` first. IOS_SIMULATOR works as it does for
// `yarn test:unit:ios`. `--families` limits the native loaders to those
// fixture directories. Omit it to load every fixture.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fixturesDir, packageDir, repoRoot } from './lib.mjs';

const STEPS = ['js', 'ios', 'android'];

const SIMULATOR_ID =
  /^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$/;

export function parseBridgeArgs(argv) {
  const onlyArg = argv.find((arg) => arg.startsWith('--only='));
  const familiesArg = argv.find((arg) => arg.startsWith('--families='));
  const selected = onlyArg ? onlyArg.slice('--only='.length).split(',') : STEPS;
  const unknown = selected.filter((step) => !STEPS.includes(step));
  const families = familiesArg
    ? familiesArg.slice('--families='.length).split(',').filter(Boolean)
    : null;
  return { selected, unknown, families };
}

// The bridge loader keeps its own DerivedData. Sharing the unit-script
// directory is wrong: ios-native-unit.sh is the only writer of its
// per-worktree DerivedData, and this xcodebuild uses different flags
// (no -enableCodeCoverage), so it rebuilds RNXHostReleaser into that tree.
// The unit script does not recompile that file, which is why
// yarn test:unit:ios can stay green.
//
// ReactNativeHost.debug.xcconfig FRAMEWORK_SEARCH_PATHS lists the prebuilt
// React-Core locations and not the source products. A command-line
// FRAMEWORK_SEARCH_PATHS= replaces the xcconfig paths, so the source
// products are appended with OTHER_CFLAGS. React-Core's own compile searches
// these directories. The host target does not, so source headers such as
// <React/RCTBridge.h>, <RCTDeprecation/RCTDeprecation.h>, and <yoga/Yoga.h>
// fail when this loader builds ReactNativeHost from scratch.
// Framework headers then import <react/...> from sibling frameworks. Those
// live under <product>/<Name>.framework/Headers, which -F does not search.
const SOURCE_PRODUCT_FRAMEWORKS = [
  'React-Core',
  'RCTDeprecation',
  'Yoga',
  'React-bridging',
  'React-cxxreact',
  'React-debug',
  'React-featureflags',
  'React-hermes',
  'React-jserrorhandler',
  'React-jsi',
  'React-jsiexecutor',
  'React-jsinspector',
  'React-jsinspectorcdp',
  'React-jsinspectornetwork',
  'React-jsinspectortracing',
  'React-jsitooling',
  'React-logger',
  'React-oscompat',
  'React-perflogger',
  'React-performancetimeline',
  'React-rendererconsistency',
  'React-rendererdebug',
  'React-runtimeexecutor',
  'React-runtimescheduler',
  'React-utils',
  // RN 0.81 dropped the one-argument RCTAppSetupDefaultModuleFromClass.
  // rnx-kit calls that only when <React_RCTAppDelegate/RCTDependencyProvider.h>
  // is not visible. This product directory makes the two-argument call compile.
  'React-RCTAppDelegate',
];

// <react/...> headers inside these built frameworks. -F on the product
// directory does not search Name.framework/Headers for that prefix.
const SOURCE_FRAMEWORK_HEADER_ROOTS = [
  'React-FabricComponents/React_FabricComponents.framework/Headers',
  'React-ImageManager/React_ImageManager.framework/Headers',
  'React-Mapbuffer/React_Mapbuffer.framework/Headers',
  'React-RCTFBReactNativeSpec/React_RCTFBReactNativeSpec.framework/Headers',
  'React-RCTRuntime/RCTRuntime.framework/Headers',
  'React-debug/React_debug.framework/Headers',
  'React-networking/React_networking.framework/Headers',
  'React-performancecdpmetrics/React_performancecdpmetrics.framework/Headers',
  'React-rendererconsistency/React_rendererconsistency.framework/Headers',
  'React-rendererdebug/React_rendererdebug.framework/Headers',
  'React-utils/React_utils.framework/Headers',
];

// The unit link of ReactNativeHost searches these product directories and
// pulls these frameworks. The xcconfig restored after ios-native-unit.sh
// does not. RCTComponentViewFactory lives in one of them.
const LINK_PRODUCTS = [
  'RCTDeprecation',
  'RCTSwiftUI',
  'RCTSwiftUIWrapper',
  'RCTTypeSafety',
  'React-Core',
  'React-CoreModules',
  'React-Fabric',
  'React-FabricComponents',
  'React-FabricImage',
  'React-ImageManager',
  'React-Mapbuffer',
  'React-NativeModulesApple',
  'React-RCTAnimatedModuleProvider',
  'React-RCTAnimation',
  'React-RCTAppDelegate',
  'React-RCTBlob',
  'React-RCTFBReactNativeSpec',
  'React-RCTFabric',
  'React-RCTImage',
  'React-RCTNetwork',
  'React-RCTRuntime',
  'React-RCTText',
  'React-RuntimeApple',
  'React-RuntimeCore',
  'React-RuntimeHermes',
  'React-bridging',
  'React-cxxreact',
  'React-debug',
  'React-defaultsnativemodule',
  'React-domnativemodule',
  'React-featureflags',
  'React-featureflagsnativemodule',
  'React-graphics',
  'React-hermes',
  'React-idlecallbacksnativemodule',
  'React-intersectionobservernativemodule',
  'React-jserrorhandler',
  'React-jsi',
  'React-jsiexecutor',
  'React-jsinspector',
  'React-jsinspectorcdp',
  'React-jsinspectornetwork',
  'React-jsinspectortracing',
  'React-jsitooling',
  'React-logger',
  'React-microtasksnativemodule',
  'React-mutationobservernativemodule',
  'React-networking',
  'React-oscompat',
  'React-perflogger',
  'React-performancecdpmetrics',
  'React-performancetimeline',
  'React-rendererconsistency',
  'React-renderercss',
  'React-rendererdebug',
  'React-runtimeexecutor',
  'React-runtimescheduler',
  'React-utils',
  'React-viewtransitionnativemodule',
  'React-webperformancenativemodule',
  'ReactCodegen',
  'ReactCommon',
  'ReactNativeHost',
  'Yoga',
];

const LINK_FRAMEWORKS = [
  'RCTFabric',
  'RCTTypeSafety',
  'ReactCommon',
  'React_Fabric',
  'React_ImageManager',
  'React_NativeModulesApple',
  'React_RCTAppDelegate',
  'React_bridging',
  'React_debug',
  'React_featureflags',
  'React_graphics',
  'React_renderercss',
  'React_rendererdebug',
  'React_utils',
  'cxxreact',
  'hermesvm',
  'jsi',
  'yoga',
  'React_RuntimeApple',
  'React_RuntimeCore',
  'React_RuntimeHermes',
  'CoreModules',
  'React_runtimescheduler',
];

// A command-line OTHER_LDFLAGS applies to every target, including StripeCore,
// which then fails looking for hermesvm. These lines are written only into
// the ReactNativeHost xcconfigs for the duration of the loader.
export function patchHostXcconfig(text, derivedData) {
  const products = LINK_PRODUCTS.map(
    (name) => `"$(PODS_CONFIGURATION_BUILD_DIR)/${name}"`
  ).join(' ');
  const frameworks = LINK_FRAMEWORKS.map(
    (name) => `-framework "${name}"`
  ).join(' ');
  const stub = `-F"${derivedData}/link-frameworks"`;
  return text
    .split('\n')
    .map((line) => {
      if (line.startsWith('FRAMEWORK_SEARCH_PATHS = ')) {
        return `${line} ${products}`;
      }
      if (line.startsWith('OTHER_LDFLAGS = ')) {
        return `${line} ${stub} ${frameworks}`;
      }
      return line;
    })
    .join('\n');
}

function hostXcconfigPaths(iosDir) {
  return ['debug', 'release'].map((config) =>
    path.join(
      iosDir,
      'Pods/Target Support Files/ReactNativeHost',
      `ReactNativeHost.${config}.xcconfig`
    )
  );
}

export function withHostLinkPatch(derivedData, runLoader, iosDir) {
  const saved = hostXcconfigPaths(iosDir)
    .filter((file) => fs.existsSync(file))
    .map((file) => [file, fs.readFileSync(file, 'utf8')]);
  // ios-native-unit.sh restores Podfile.lock to its pre-source snapshot and
  // leaves Pods/Manifest.lock on the installed source pods. ReactTestApp
  // stops when those two files differ.
  const podLock = path.join(iosDir, 'Podfile.lock');
  const manifest = path.join(iosDir, 'Pods/Manifest.lock');
  const restoreLock = fs.existsSync(podLock) && fs.existsSync(manifest);
  const podLockText = restoreLock ? fs.readFileSync(podLock, 'utf8') : '';
  try {
    for (const [file, text] of saved) {
      fs.writeFileSync(file, patchHostXcconfig(text, derivedData));
    }
    if (restoreLock) {
      fs.writeFileSync(podLock, fs.readFileSync(manifest));
    }
    return runLoader();
  } finally {
    for (const [file, text] of saved) {
      fs.writeFileSync(file, text);
    }
    if (restoreLock) {
      fs.writeFileSync(podLock, podLockText);
    }
  }
}

function bridgeOtherCflags() {
  const flags = [
    ...SOURCE_PRODUCT_FRAMEWORKS.map(
      (name) => `-F$(PODS_CONFIGURATION_BUILD_DIR)/${name}`
    ),
    ...SOURCE_FRAMEWORK_HEADER_ROOTS.map(
      (root) => `-I$(PODS_CONFIGURATION_BUILD_DIR)/${root}`
    ),
  ];
  return `OTHER_CFLAGS=$(inherited) ${flags.join(' ')}`;
}
function sourceDerivedDataPath(root = repoRoot) {
  if (process.env.DERIVED_DATA_PATH) return process.env.DERIVED_DATA_PATH;
  const real = fs.realpathSync(root);
  const digest = createHash('sha256').update(real).digest('hex').slice(0, 12);
  const key = `${path.basename(real)}-${digest}`;
  return path.join(
    os.homedir(),
    'Library/Developer/Xcode/DerivedData',
    `stripe-rn-bridge-src-${key}`
  );
}

const FINANCIAL_CONNECTIONS_METHOD = 'StripeFinancialConnections.';

function hasFinancialConnectionsFixture(family) {
  const dir = path.join(fixturesDir, family);
  if (!fs.existsSync(dir)) return false;
  return fs
    .readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .some((name) => {
      const fixture = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
      return fixture.method?.startsWith(FINANCIAL_CONNECTIONS_METHOD) === true;
    });
}

/**
 * `null` or an empty list loads every fixture family. The financial-connections
 * methods moved off the umbrella, so that package's loader runs whenever a
 * selected family holds a StripeFinancialConnections fixture.
 */
export function runsFinancialConnections(families) {
  return !families?.length || families.some(hasFinancialConnectionsFixture);
}

/**
 * Native loader invocations. `families` narrows which fixture directories
 * the XCTest and Robolectric loaders read. `null` loads every fixture.
 * `exists` tells whether a repo-relative path exists.
 *
 * Financial-connections fixtures are executed by the package tests, so the
 * package task joins the same Gradle invocation with its own `--tests` filter.
 */
export function nativeLoaderPlan(
  families,
  exists = (relative) => fs.existsSync(path.join(repoRoot, relative))
) {
  const familyList = families?.length ? families.join(',') : '';
  const destination = process.env.IOS_SIMULATOR || 'iPhone 18 Pro Max';
  const specifier = SIMULATOR_ID.test(destination)
    ? `id=${destination}`
    : `name=${destination}`;
  const iosArgs = [
    'test',
    '-workspace',
    'example/ios/example.xcworkspace',
    '-destination',
    `platform=iOS Simulator,${specifier}`,
    '-scheme',
    'ReactTestApp',
    '-only-testing:ReactTestAppTests/BridgeContractTests',
  ];
  if (runsFinancialConnections(families)) {
    iosArgs.push(
      '-only-testing:ReactTestAppTests/FinancialConnectionsBridgeContractTests'
    );
  }
  iosArgs.push('-derivedDataPath', sourceDerivedDataPath(), bridgeOtherCflags());
  const androidArgs = [
    // The library sources reach Gradle through example/node_modules, a
    // symlink that file watching and Kotlin incremental builds miss.
    '--no-watch-fs',
    '-Pkotlin.incremental=false',
  ];
  const testTasks = [':stripe_stripe-react-native:testDebugUnitTest'];
  // Gradle fails the build when a requested project does not exist.
  if (exists('packages/issuing/android')) {
    testTasks.push(':stripe_react-native-issuing:testDebugUnitTest');
  }
  // --tests applies only to the task right before it.
  for (const task of testTasks) {
    androidArgs.push(
      task,
      '--tests',
      'com.reactnativestripesdk.bridgecontracts.*'
    );
  }
  if (runsFinancialConnections(families)) {
    androidArgs.push(
      ':stripe_react-native-financial-connections:testDebugUnitTest',
      '--tests',
      'com.reactnativestripe.financialconnections.FinancialConnectionsBridgeContractTest',
      // The package test reads this directory via bridgeContracts.fixturesDir.
      `-PbridgeContracts.fixturesDir=${fixturesDir}`
    );
  }
  if (familyList) {
    androidArgs.push(`-PbridgeContracts.families=${familyList}`);
  }
  return {
    ios: {
      args: iosArgs,
      env: familyList
        ? { TEST_RUNNER_BRIDGE_FIXTURE_FAMILIES: familyList }
        : {},
    },
    android: { args: androidArgs },
  };
}

// CocoaPods still emits -framework hermes. RN 0.81 ships hermesvm.framework.
// A hermes.framework whose binary points at that slice satisfies the flag
// and keeps the install name @rpath/hermesvm.framework/hermesvm.
function prepareHermesLinkStub(derivedData) {
  const slice = path.join(
    repoRoot,
    'example/ios/Pods/hermes-engine/destroot/Library/Frameworks/universal/hermesvm.xcframework/ios-arm64_x86_64-simulator/hermesvm.framework/hermesvm'
  );
  const framework = path.join(
    derivedData,
    'link-frameworks',
    'hermes.framework'
  );
  fs.mkdirSync(framework, { recursive: true });
  const binary = path.join(framework, 'hermes');
  fs.rmSync(binary, { force: true });
  fs.symlinkSync(slice, binary);
}

function run(title, command, args, cwd, extraEnv) {
  console.log(`\n▶ ${title}\n  ${command} ${args.join(' ')}`);
  const result = spawnSync(command, args, {
    cwd,
    stdio: 'inherit',
    env: extraEnv ? { ...process.env, ...extraEnv } : process.env,
  });
  if (result.status !== 0) {
    console.error(
      `✖ ${title} failed (exit ${result.status ?? result.signal})`
    );
    process.exit(result.status ?? 1);
  }
}

export function main(argv = process.argv) {
  const { selected, unknown, families } = parseBridgeArgs(argv);
  if (unknown.length) {
    console.error(
      `Unknown step(s): ${unknown.join(', ')}. Use ${STEPS.join(', ')}.`
    );
    process.exit(2);
  }
  if (families) {
    for (const family of families) {
      const dir = path.join(packageDir, 'fixtures', family);
      if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
        console.error(`Unknown fixture family "${family}".`);
        process.exit(2);
      }
    }
  }

  if (selected.includes('js')) {
    run(
      'Fixture checks',
      'node',
      [path.join(packageDir, 'scripts/check.mjs')],
      repoRoot
    );
    run(
      'Jest contract test',
      'yarn',
      [
        'jest',
        'src/types/__tests__/bridgeContracts.test.tsx',
        'packages/financial-connections/__tests__/bridgeContracts.test.ts',
      ],
      repoRoot
    );
  }

  const loaders = nativeLoaderPlan(families);
  if (selected.includes('ios')) {
    const derivedData = sourceDerivedDataPath();
    prepareHermesLinkStub(derivedData);
    const status = withHostLinkPatch(
      derivedData,
      () => {
        console.log(
          `\n▶ XCTest fixture loader\n  xcodebuild ${loaders.ios.args.join(' ')}`
        );
        const result = spawnSync('xcodebuild', loaders.ios.args, {
          cwd: repoRoot,
          stdio: 'inherit',
          env: { ...process.env, ...loaders.ios.env },
        });
        return result.status ?? 1;
      },
      path.join(repoRoot, 'example/ios')
    );
    if (status !== 0) {
      console.error(`✖ XCTest fixture loader failed (exit ${status})`);
      process.exit(status);
    }
  }

  if (selected.includes('android')) {
    const androidDir = path.join(repoRoot, 'example/android');
    run(
      'Robolectric fixture loader',
      './gradlew',
      loaders.android.args,
      androidDir
    );
  }

  console.log(`\n✔ Bridge contract tier passed (${selected.join(', ')})`);
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main(process.argv);
}
