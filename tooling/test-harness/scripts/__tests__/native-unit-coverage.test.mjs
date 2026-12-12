import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { listNativeSources } from '../native-coverage-lib.mjs';
import {
  androidUnitInvocation,
  copyUnitCoverageReports,
  modulesFromSettings,
  runAndroidUnit,
  unitCoverageXml,
} from '../../../../scripts/test-unit-android.mjs';
import { iosUnitArgs } from '../../../../scripts/test-unit-ios.mjs';

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../..'
);

test('test:unit:ios enables coverage and writes unit.xcresult', () => {
  const pkg = JSON.parse(
    fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8')
  );
  assert.equal(pkg.scripts['test:unit:ios'], 'node scripts/test-unit-ios.mjs');
  assert.equal(
    pkg.scripts['test:unit:android'],
    'node scripts/test-unit-android.mjs'
  );
  const defaults = iosUnitArgs({});
  assert.equal(
    defaults[defaults.indexOf('-destination') + 1],
    'platform=iOS Simulator,name=iPhone 18 Pro Max'
  );
  assert.equal(defaults[defaults.indexOf('-enableCodeCoverage') + 1], 'YES');
  assert.equal(
    defaults[defaults.indexOf('-resultBundlePath') + 1],
    'coverage/ios/unit.xcresult'
  );
  const selected = iosUnitArgs({
    IOS_SIMULATOR: 'CAE7647F-29BE-4950-9FBC-317970191AAF',
  });
  assert.equal(
    selected[selected.indexOf('-destination') + 1],
    'platform=iOS Simulator,id=CAE7647F-29BE-4950-9FBC-317970191AAF'
  );
  const named = iosUnitArgs({ IOS_SIMULATOR: 'iPhone 15' });
  assert.equal(
    named[named.indexOf('-destination') + 1],
    'platform=iOS Simulator,name=iPhone 15'
  );
  assert.equal(defaults.includes('-derivedDataPath'), false);
  const derived = iosUnitArgs({ DERIVED_DATA_PATH: '/tmp/ios-unit-dd' });
  assert.equal(
    derived[derived.indexOf('-derivedDataPath') + 1],
    '/tmp/ios-unit-dd'
  );
});

test('test-unit-ios.mjs clears unit.xcresult and returns the xcodebuild status', () => {
  const realBundle = path.join(repoRoot, 'coverage/ios/unit.xcresult');
  const realExisted = fs.existsSync(realBundle);
  const root = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), 'ios-main-'))
  );
  fs.mkdirSync(path.join(root, 'scripts'), { recursive: true });
  fs.copyFileSync(
    path.join(repoRoot, 'scripts/test-unit-ios.mjs'),
    path.join(root, 'scripts/test-unit-ios.mjs')
  );
  const bin = path.join(root, 'bin');
  fs.mkdirSync(bin);
  const log = path.join(root, 'xcodebuild.json');
  const xcodebuild = path.join(bin, 'xcodebuild');
  const fake = `#!${process.execPath}
const fs = require('fs');
fs.writeFileSync(${JSON.stringify(log)}, JSON.stringify({
  argv: process.argv.slice(2),
  cwd: process.cwd(),
}));
process.exit(Number(process.env.XCODEBUILD_STATUS ?? '0'));
`;
  const installFake = () => fs.writeFileSync(xcodebuild, fake, { mode: 0o755 });
  installFake();
  const stale = path.join(root, 'coverage/ios/unit.xcresult');
  fs.mkdirSync(stale, { recursive: true });
  fs.writeFileSync(path.join(stale, 'Info.plist'), 'stale');
  const env = {
    ...process.env,
    PATH: bin,
    IOS_SIMULATOR: 'CAE7647F-29BE-4950-9FBC-317970191AAF',
    XCODEBUILD_STATUS: '7',
  };
  const run = () =>
    spawnSync(
      process.execPath,
      [path.join(root, 'scripts/test-unit-ios.mjs')],
      {
        encoding: 'utf8',
        env,
      }
    );
  const failed = run();
  assert.equal(failed.status, 7);
  assert.equal(fs.existsSync(path.join(stale, 'Info.plist')), false);
  assert.equal(fs.existsSync(stale), false);
  assert.equal(fs.existsSync(path.join(root, 'coverage/ios')), true);
  const recorded = JSON.parse(fs.readFileSync(log, 'utf8'));
  assert.equal(recorded.cwd, root);
  assert.deepEqual(
    recorded.argv,
    iosUnitArgs({ IOS_SIMULATOR: env.IOS_SIMULATOR })
  );

  fs.rmSync(xcodebuild);
  const missing = run();
  assert.equal(missing.status, 1);
  installFake();

  fs.mkdirSync(stale, { recursive: true });
  fs.writeFileSync(path.join(stale, 'Info.plist'), 'stale');
  env.XCODEBUILD_STATUS = '0';
  const passed = run();
  assert.equal(passed.status, 0, passed.stderr);
  assert.equal(fs.existsSync(stale), false);
  assert.equal(fs.existsSync(realBundle), realExisted);
});

test('settings discovery keeps only SDK modules that have unit tests', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'android-plan-'));
  const settingsDir = path.join(root, 'example/android');
  fs.mkdirSync(settingsDir, { recursive: true });
  fs.writeFileSync(
    path.join(settingsDir, 'settings.gradle'),
    [
      "def fooProjectPath = ':stripe_react-native-foo'",
      "project(fooProjectPath).projectDir = new File(settingsDir, '../../packages/foo/android')",
      "def barProjectPath = ':stripe_react-native-bar'",
      "project(barProjectPath).projectDir = new File(settingsDir, '../../packages/bar/android')",
      '',
    ].join('\n')
  );
  fs.mkdirSync(path.join(root, 'packages/foo/android/src/test/java'), {
    recursive: true,
  });
  fs.writeFileSync(
    path.join(root, 'packages/foo/android/src/test/java/FooTest.kt'),
    'class FooTest\n'
  );
  fs.mkdirSync(path.join(root, 'packages/bar/android/src/main/java'), {
    recursive: true,
  });
  fs.writeFileSync(
    path.join(root, 'packages/bar/android/src/main/java/Bar.kt'),
    'class Bar\n'
  );
  const settings = fs.readFileSync(
    path.join(settingsDir, 'settings.gradle'),
    'utf8'
  );
  assert.deepEqual(
    modulesFromSettings(settings, settingsDir).map((mod) => mod.project),
    [':stripe_react-native-foo', ':stripe_react-native-bar']
  );
  assert.deepEqual(
    modulesFromSettings(
      `${settings}project(unboundProjectPath).projectDir = new File(settingsDir, '../../packages/unbound/android')\n`,
      settingsDir
    ).map((mod) => mod.project),
    [':stripe_react-native-foo', ':stripe_react-native-bar']
  );
  const withoutLegacy = androidUnitInvocation(root);
  assert.deepEqual(
    withoutLegacy.modules.map((mod) => mod.project),
    [':stripe_react-native-foo']
  );
  fs.mkdirSync(path.join(root, 'android/src/test/java'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'android/src/test/java/LegacyTest.kt'),
    'class LegacyTest\n'
  );
  const withLegacy = androidUnitInvocation(root);
  assert.deepEqual(
    withLegacy.modules.map((mod) => mod.project),
    [':stripe_react-native-foo', ':stripe_stripe-react-native']
  );
  assert.deepEqual(withLegacy.args, [
    ':stripe_react-native-foo:testDebugUnitTest',
    ':stripe_react-native-foo:createDebugUnitTestCoverageReport',
    ':stripe_stripe-react-native:testDebugUnitTest',
    ':stripe_stripe-react-native:createDebugUnitTestCoverageReport',
  ]);
  assert.equal(withLegacy.args.includes('--offline'), false);
  assert.equal(
    withLegacy.env.GRADLE_USER_HOME,
    path.join(os.homedir(), '.gradle')
  );
  assert.equal(withLegacy.cwd, settingsDir);
});

test('only *Test or *Tests Kotlin and Java files under src/test count as unit tests', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'android-tests-'));
  const settingsDir = path.join(root, 'example/android');
  fs.mkdirSync(settingsDir, { recursive: true });
  const modules = {
    helper: 'TestHelper.kt',
    java: 'JavaTest.java',
    plural: 'PluralTests.kt',
  };
  const lines = [];
  for (const [name, file] of Object.entries(modules)) {
    lines.push(`def ${name}ProjectPath = ':stripe_react-native-${name}'`);
    lines.push(
      `project(${name}ProjectPath).projectDir = new File(settingsDir, '../../packages/${name}/android')`
    );
    const testFile = path.join(
      root,
      `packages/${name}/android/src/test/java/${file}`
    );
    fs.mkdirSync(path.dirname(testFile), { recursive: true });
    fs.writeFileSync(testFile, '');
  }
  fs.writeFileSync(path.join(settingsDir, 'settings.gradle'), lines.join('\n'));
  assert.deepEqual(
    androidUnitInvocation(root).modules.map((mod) => mod.project),
    [':stripe_react-native-java', ':stripe_react-native-plural']
  );
});

test('the repo unit plan covers every SDK module that has unit tests', () => {
  const invocation = androidUnitInvocation(repoRoot);
  // Connect, core, payments, and the legacy root android module each have src/test.
  // Extend this list when FC / issuing land unit trees.
  assert.deepEqual(
    invocation.modules.map((mod) => mod.project),
    [
      ':stripe_react-native-connect',
      ':stripe_react-native-core',
      ':stripe_react-native-payments',
      ':stripe_stripe-react-native',
    ]
  );
  assert.ok(
    invocation.modules.every((mod) =>
      fs.existsSync(path.join(mod.projectDir, 'src/test'))
    )
  );
  assert.equal(invocation.args.includes('--offline'), false);
  assert.equal(invocation.args.length, invocation.modules.length * 2 + 1);
  assert.equal(
    invocation.args.at(-1),
    ':stripe_react-native-payments:verifyPaymentsGuards'
  );
  for (const mod of invocation.modules) {
    assert.ok(invocation.args.includes(`${mod.project}:testDebugUnitTest`));
    assert.ok(
      invocation.args.includes(
        `${mod.project}:createDebugUnitTestCoverageReport`
      )
    );
    const gradle = fs.readFileSync(
      path.join(mod.projectDir, 'build.gradle'),
      'utf8'
    );
    assert.match(gradle, /enableUnitTestCoverage = true/);
    assert.match(gradle, /includeNoLocationClasses = true/);
    assert.match(gradle, /excludes = \['jdk\.internal\.\*'\]/);
  }
  const source = fs.readFileSync(
    path.join(repoRoot, 'scripts/test-unit-android.mjs'),
    'utf8'
  );
  assert.equal(source.includes('--offline'), false);
  assert.equal(source.includes('shell:'), false);
});

test('the payments guard task joins the gradle invocation only when payments has unit tests', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'android-guards-'));
  const settingsDir = path.join(root, 'example/android');
  fs.mkdirSync(settingsDir, { recursive: true });
  fs.writeFileSync(
    path.join(settingsDir, 'settings.gradle'),
    "def paymentsProjectPath = ':stripe_react-native-payments'\nproject(paymentsProjectPath).projectDir = new File(settingsDir, '../../packages/payments/android')\n"
  );
  assert.deepEqual(androidUnitInvocation(root).args, []);

  const testFile = path.join(
    root,
    'packages/payments/android/src/test/java/PaymentsTest.kt'
  );
  fs.mkdirSync(path.dirname(testFile), { recursive: true });
  fs.writeFileSync(testFile, 'class PaymentsTest\n');
  assert.deepEqual(androidUnitInvocation(root).args, [
    ':stripe_react-native-payments:testDebugUnitTest',
    ':stripe_react-native-payments:createDebugUnitTestCoverageReport',
    ':stripe_react-native-payments:verifyPaymentsGuards',
  ]);
});

test('android coverage scope includes core when legacy unit tests measure it', () => {
  const scope = listNativeSources(repoRoot, 'android');
  const coreIncluded = [
    'packages/core/android/src/main/java/com/reactnativestripe/core/StripeSdkModule.kt',
    'packages/core/android/src/main/java/com/reactnativestripe/core/StripeClientHolder.kt',
    'packages/core/android/src/main/java/com/reactnativestripe/core/ThreeDSecureMapper.kt',
    'packages/core/android/src/main/java/com/reactnativestripe/core/StripeCoreSdkPackage.kt',
    'packages/core/android/src/main/java/com/reactnativestripe/core/ProcessClientGuard.kt',
  ];
  const paymentsIncluded = [
    'packages/payments/android/src/main/java/com/reactnativestripesdk/StripePaymentsModule.kt',
    'packages/payments/android/src/main/java/com/reactnativestripe/payments/StripePaymentsPackage.kt',
  ];
  for (const file of [...coreIncluded, ...paymentsIncluded]) {
    assert.equal(fs.existsSync(path.join(repoRoot, file)), true, file);
    assert.equal(scope.includes(file), true, file);
  }
  assert.equal(
    scope.includes(
      'packages/payments/android/src/main/java/com/reactnativestripesdk/customersheet/ReactNativeCustomerAdapter.kt'
    ),
    true
  );
  assert.equal(
    scope.includes(
      'packages/payments/android/src/main/java/com/reactnativestripesdk/customersheet/ReactNativeCustomerSessionProvider.kt'
    ),
    true
  );
  const modules = androidUnitInvocation(repoRoot).modules.map((mod) =>
    path.relative(repoRoot, mod.projectDir).split(path.sep).join('/')
  );
  assert.deepEqual(modules, [
    'packages/connect/android',
    'packages/core/android',
    'packages/payments/android',
    'android',
  ]);
  for (const file of scope) {
    assert.equal(
      modules.some((mod) => file.startsWith(`${mod}/src/main/`)) ||
        file.startsWith('packages/core/android/src/main/') ||
        file.startsWith('packages/connect/native/android/src/main/'),
      true,
      file
    );
  }
});

test('android coverage scope lists each core source once', () => {
  const scope = listNativeSources(repoRoot, 'android');
  const coreIncluded = [
    'packages/core/android/src/main/java/com/reactnativestripe/core/StripeSdkModule.kt',
    'packages/core/android/src/main/java/com/reactnativestripe/core/StripeClientHolder.kt',
    'packages/core/android/src/main/java/com/reactnativestripe/core/ThreeDSecureMapper.kt',
    'packages/core/android/src/main/java/com/reactnativestripe/core/StripeCoreSdkPackage.kt',
    'packages/core/android/src/main/java/com/reactnativestripe/core/ProcessClientGuard.kt',
  ];
  for (const file of coreIncluded) {
    assert.equal(
      scope.filter((entry) => entry === file).length,
      1,
      file
    );
  }
  // Same file name in another package stays. Dedupe is by repo-relative path.
  assert.deepEqual(
    scope.filter((entry) => entry.endsWith('/StripeSdkModule.kt')),
    [
      'android/src/main/java/com/reactnativestripesdk/StripeSdkModule.kt',
      'packages/core/android/src/main/java/com/reactnativestripe/core/StripeSdkModule.kt',
    ]
  );
  assert.equal(new Set(scope).size, scope.length);
  assert.equal(
    scope.includes(
      'packages/payments/android/src/main/java/com/reactnativestripesdk/checkout/CheckoutGooglePayProbe.kt'
    ),
    true
  );
});

test('runAndroidUnit is one gradle invocation and copies each report.xml', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'android-run-'));
  const settingsDir = path.join(root, 'example/android');
  fs.mkdirSync(settingsDir, { recursive: true });
  fs.writeFileSync(path.join(settingsDir, 'gradlew'), '');
  fs.writeFileSync(
    path.join(settingsDir, 'settings.gradle'),
    "def fooProjectPath = ':stripe_react-native-foo'\nproject(fooProjectPath).projectDir = new File(settingsDir, '../../packages/foo/android')\n"
  );
  const projectDir = path.join(root, 'packages/foo/android');
  fs.mkdirSync(path.join(projectDir, 'src/test/java'), { recursive: true });
  fs.writeFileSync(
    path.join(projectDir, 'src/test/java/FooTest.kt'),
    'class FooTest\n'
  );
  const xml = path.join(
    projectDir,
    'build/reports/coverage/test/debug/report.xml'
  );
  fs.mkdirSync(path.dirname(xml), { recursive: true });
  fs.writeFileSync(
    xml,
    '<report><package name="com/foo"><sourcefile name="A.kt"><counter type="LINE" missed="0" covered="1"/></sourcefile></package></report>'
  );
  const calls = [];
  const ok = runAndroidUnit(root, (command, args, options) => {
    calls.push({ command, args, options });
    return { status: 0 };
  });
  assert.deepEqual(ok, { status: 0, copied: [':stripe_react-native-foo'] });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].command, path.join(settingsDir, 'gradlew'));
  assert.equal(calls[0].options.cwd, settingsDir);
  assert.equal(calls[0].options.stdio, 'inherit');
  assert.equal(calls[0].options.env.PATH, process.env.PATH);
  assert.equal(calls[0].args.includes('--offline'), false);
  assert.deepEqual(calls[0].args, [
    ':stripe_react-native-foo:testDebugUnitTest',
    ':stripe_react-native-foo:createDebugUnitTestCoverageReport',
  ]);
  assert.equal(
    calls[0].options.env.GRADLE_USER_HOME,
    path.join(os.homedir(), '.gradle')
  );
  const copied = path.join(
    root,
    'coverage/android/stripe_react-native-foo.xml'
  );
  assert.equal(fs.readFileSync(copied, 'utf8').includes('LINE'), true);

  const failed = runAndroidUnit(root, () => ({ status: 4 }));
  assert.equal(failed.status, 4);
  const unknown = runAndroidUnit(root, () => ({ status: null }));
  assert.equal(unknown.status, 1);

  const none = fs.mkdtempSync(path.join(os.tmpdir(), 'android-none-'));
  fs.mkdirSync(path.join(none, 'example/android'), { recursive: true });
  fs.writeFileSync(
    path.join(none, 'example/android/settings.gradle'),
    "def barProjectPath = ':stripe_react-native-bar'\nproject(barProjectPath).projectDir = new File(settingsDir, '../../packages/bar/android')\n"
  );
  fs.mkdirSync(path.join(none, 'packages/bar/android'), { recursive: true });
  let spawned = false;
  const empty = runAndroidUnit(none, () => {
    spawned = true;
    return { status: 0 };
  });
  assert.equal(empty.status, 1);
  assert.match(empty.error, /no Android unit-test modules/);
  assert.equal(spawned, false);
});

test('test-unit-android.mjs exits with the gradle status or 1 when nothing is planned', () => {
  const fixture = (settings) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'android-main-'));
    fs.mkdirSync(path.join(root, 'scripts'));
    fs.copyFileSync(
      path.join(repoRoot, 'scripts/test-unit-android.mjs'),
      path.join(root, 'scripts/test-unit-android.mjs')
    );
    fs.mkdirSync(path.join(root, 'example/android'), { recursive: true });
    fs.writeFileSync(
      path.join(root, 'example/android/settings.gradle'),
      settings
    );
    return root;
  };
  const run = (root) =>
    spawnSync(
      process.execPath,
      [path.join(root, 'scripts/test-unit-android.mjs')],
      { encoding: 'utf8' }
    );

  const none = run(fixture(''));
  assert.equal(none.status, 1);
  assert.match(none.stderr, /\[coverage\] no Android unit-test modules/);

  const root = fixture(
    "def fooProjectPath = ':stripe_react-native-foo'\nproject(fooProjectPath).projectDir = new File(settingsDir, '../../packages/foo/android')\n"
  );
  const projectDir = path.join(root, 'packages/foo/android');
  fs.mkdirSync(path.join(projectDir, 'src/test/java'), { recursive: true });
  fs.writeFileSync(path.join(projectDir, 'src/test/java/FooTest.kt'), '');
  const gradlew = path.join(root, 'example/android/gradlew');
  fs.writeFileSync(gradlew, '#!/bin/sh\nexit 4\n', { mode: 0o755 });
  const failed = run(root);
  assert.equal(failed.status, 4);
  assert.equal(fs.existsSync(path.join(root, 'coverage/android')), false);

  fs.writeFileSync(gradlew, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  const xml = path.join(projectDir, 'build/reports/coverage/report.xml');
  fs.mkdirSync(path.dirname(xml), { recursive: true });
  fs.writeFileSync(xml, '<report/>');
  const passed = run(root);
  assert.equal(passed.status, 0, passed.stderr);
  assert.equal(
    fs.readFileSync(
      path.join(root, 'coverage/android/stripe_react-native-foo.xml'),
      'utf8'
    ),
    '<report/>'
  );
});

test('unit coverage xml must be the single report under build/reports/coverage', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'android-xml-'));
  assert.throws(() => unitCoverageXml(root), /missing coverage report/);
  const coverage = path.join(root, 'build/reports/coverage');
  fs.mkdirSync(coverage, { recursive: true });
  assert.throws(() => unitCoverageXml(root), /empty coverage report/);
  const first = path.join(coverage, 'test/debug/report.xml');
  const second = path.join(coverage, 'other/report.xml');
  fs.mkdirSync(path.dirname(first), { recursive: true });
  fs.mkdirSync(path.dirname(second), { recursive: true });
  fs.writeFileSync(first, '<report/>');
  fs.writeFileSync(second, '<report/>');
  assert.throws(() => unitCoverageXml(root), /ambiguous coverage report/);
  fs.rmSync(second);
  assert.equal(unitCoverageXml(root), first);
  const dest = copyUnitCoverageReports(root, [
    { project: ':stripe_react-native-foo', projectDir: root },
  ]);
  assert.equal(
    dest[0],
    path.join(root, 'coverage/android/stripe_react-native-foo.xml')
  );
  assert.equal(fs.readFileSync(dest[0], 'utf8'), '<report/>');
});

test('payments probe-test coverage is merged with the legacy sibling report', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'android-merge-'));
  const probe = path.join(
    root,
    'packages/payments/android/build/reports/coverage/test/debug/report.xml'
  );
  const legacy = path.join(
    root,
    'android/build/reports/coverage/test/debug/report.xml'
  );
  const sibling = path.join(
    root,
    'android/build/reports/coverage/test/debug/payments-report.xml'
  );
  fs.mkdirSync(path.dirname(probe), { recursive: true });
  fs.mkdirSync(path.dirname(legacy), { recursive: true });
  const source = (name, lines, methodMissed, methodCovered) =>
    `<sourcefile name="${name}">${lines}<counter type="LINE" missed="${lines.includes('ci="0"') ? 1 : 0}" covered="1"/><counter type="METHOD" missed="${methodMissed}" covered="${methodCovered}"/></sourcefile>`;
  const line = (nr, covered) =>
    `<line nr="${nr}" mi="${covered ? 0 : 1}" ci="${covered ? 1 : 0}" mb="0" cb="0"/>`;
  const method = (name, covered) =>
    `<method name="${name}" desc="()V" line="1"><counter type="METHOD" missed="${covered ? 0 : 1}" covered="${covered ? 1 : 0}"/></method>`;
  const klass = (sourceName, methods) =>
    `<class name="com/reactnativestripesdk/checkout/GooglePayProbeResult" sourcefilename="${sourceName}">${methods}</class>`;
  fs.writeFileSync(
    probe,
    `<report name="probe"><package name="com/reactnativestripesdk/checkout">${klass(
      'CheckoutGooglePayProbe.kt',
      method('outcome', true) + method('probe', false)
    )}${source(
      'CheckoutGooglePayProbe.kt',
      line(1, true) + line(2, false),
      1,
      1
    )}${source('OnlyProbe.kt', line(1, true), 0, 1)}</package></report>`
  );
  fs.writeFileSync(legacy, '<report name="legacy"/>');
  fs.writeFileSync(
    sibling,
    `<report name="sibling"><package name="com/reactnativestripesdk/checkout">${klass(
      'CheckoutGooglePayProbe.kt',
      method('outcome', false) + method('probe', true)
    )}${source(
      'CheckoutGooglePayProbe.kt',
      line(1, false) + line(2, true),
      1,
      1
    )}${source('OnlySibling.kt', line(4, true), 0, 1)}</package></report>`
  );
  copyUnitCoverageReports(root, [
    {
      project: ':stripe_react-native-payments',
      projectDir: path.join(root, 'packages/payments/android'),
    },
    {
      project: ':stripe_stripe-react-native',
      projectDir: path.join(root, 'android'),
    },
  ]);
  const merged = fs.readFileSync(
    path.join(root, 'coverage/android/stripe_react-native-payments.xml'),
    'utf8'
  );
  assert.match(
    merged,
    /<sourcefile name="CheckoutGooglePayProbe\.kt">[\s\S]*<counter type="LINE" missed="0" covered="2"\/>/
  );
  assert.match(
    merged,
    /<sourcefile name="CheckoutGooglePayProbe\.kt">[\s\S]*<counter type="METHOD" missed="0" covered="2"\/>/
  );
  assert.match(merged, /<sourcefile name="OnlyProbe\.kt">/);
  assert.match(merged, /<sourcefile name="OnlySibling\.kt">/);
  assert.equal(merged.includes('missed="1" covered="1"'), false);
});

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function coverageProfile(dir) {
  const main = path.join(dir, 'main.c');
  fs.writeFileSync(main, 'int main(void){return 0;}\n');
  const bin = path.join(dir, 'main');
  const raw = path.join(dir, 'default.profraw');
  const data = path.join(dir, 'default.profdata');
  const compiled = spawnSync(
    'xcrun',
    [
      'clang',
      '-fprofile-instr-generate',
      '-fcoverage-mapping',
      main,
      '-o',
      bin,
    ],
    { encoding: 'utf8' }
  );
  assert.equal(compiled.status, 0, compiled.stderr);
  const ran = spawnSync(bin, [], {
    env: { ...process.env, LLVM_PROFILE_FILE: raw },
    encoding: 'utf8',
  });
  assert.equal(ran.status, 0, ran.stderr);
  const merged = spawnSync(
    'xcrun',
    ['llvm-profdata', 'merge', '-sparse', raw, '-o', data],
    { encoding: 'utf8' }
  );
  assert.equal(merged.status, 0, merged.stderr);
  return data;
}

function coverageReport(profile, object) {
  const report = spawnSync(
    'xcrun',
    ['llvm-cov', 'report', `-instr-profile=${profile}`, object],
    { encoding: 'utf8' }
  );
  assert.equal(report.status, 0, `${report.stderr}\n${report.stdout}`);
  return report.stdout;
}

test('clang coverage wrapper records the real .m path for macro-only sources', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ios-cov-clang-'));
  const profile = coverageProfile(root);
  const clang = path.join(repoRoot, 'scripts/ios-unit-coverage-clang.sh');
  const sources = [
    'ios/PaymentMethodMessagingElementHandler.m',
    'ios/ConnectAccountOnboarding/ConnectAccountOnboardingViewManager.m',
    'ios/Other.m',
  ];
  for (const rel of sources) {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, 'void keep(void) {}\n');
    const object = path.join(root, `${rel.replaceAll('/', '_')}.o`);
    const compiled = spawnSync(
      clang,
      [
        '-fprofile-instr-generate',
        '-fcoverage-mapping',
        '-c',
        full,
        '-o',
        object,
      ],
      { encoding: 'utf8' }
    );
    assert.equal(compiled.status, 0, compiled.stderr);
    const report = coverageReport(profile, object);
    assert.match(report, new RegExp(escapeRegExp(full)));
    assert.equal(report.includes(`${path.sep}stripe-rn-cov.`), false);
    const symbols = spawnSync('nm', [object], { encoding: 'utf8' });
    assert.equal(symbols.status, 0, symbols.stderr);
    if (rel.endsWith('Other.m')) {
      assert.equal(symbols.stdout.includes('stripe_rn_coverage_anchor'), false);
    } else {
      assert.match(symbols.stdout, /stripe_rn_coverage_anchor/);
    }
  }
});

test('clang coverage wrapper execs xcrun clang immediately for other sources', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ios-cov-exec-'));
  const bin = path.join(root, 'bin');
  const tmp = path.join(root, 'tmp');
  fs.mkdirSync(bin);
  fs.mkdirSync(tmp);
  const log = path.join(root, 'xcrun.json');
  fs.writeFileSync(
    path.join(bin, 'xcrun'),
    `#!${process.execPath}
const fs = require('fs');
fs.writeFileSync(${JSON.stringify(log)}, JSON.stringify({
  argv: process.argv.slice(2),
  cc: process.env.CC ?? null,
  swiftExec: process.env.SWIFT_EXEC ?? null,
}));
process.exit(0);
`,
    { mode: 0o755 }
  );
  const source = path.join(root, 'ios/Other.m');
  const args = ['-c', source, '-o', path.join(root, 'other.o')];
  const ran = spawnSync(
    path.join(repoRoot, 'scripts/ios-unit-coverage-clang.sh'),
    args,
    {
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${bin}${path.delimiter}${process.env.PATH ?? ''}`,
        TMPDIR: tmp,
        CC: 'wrapper',
        SWIFT_EXEC: 'swift-wrapper',
      },
    }
  );
  assert.equal(ran.status, 0, ran.stderr);
  assert.deepEqual(JSON.parse(fs.readFileSync(log, 'utf8')), {
    argv: ['clang', ...args],
    cc: null,
    swiftExec: null,
  });
  assert.deepEqual(fs.readdirSync(tmp), []);
});

test('swift coverage overlay records the real Swift path', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ios-cov-swift-'));
  const profile = coverageProfile(root);
  const sourceDir = path.join(root, 'ios');
  const source = path.join(sourceDir, 'StripeSdkEmitter.swift');
  fs.mkdirSync(sourceDir);
  const body = [
    'import Foundation',
    '@objc public protocol StripeSdkEmitter { func ping() }',
    '',
  ].join('\n');
  fs.writeFileSync(source, body);
  const externalDir = path.join(root, 'anchors');
  const external = path.join(externalDir, 'StripeSdkEmitter.swift');
  fs.mkdirSync(externalDir);
  fs.writeFileSync(
    external,
    `${body}@used\nfunc stripeRnCoverageAnchor_StripeSdkEmitter() {}\n`
  );
  const overlay = path.join(root, 'overlay.yaml');
  fs.writeFileSync(
    overlay,
    [
      'version: 0',
      'roots:',
      `  - name: ${sourceDir}`,
      '    type: directory',
      '    contents:',
      '    - name: StripeSdkEmitter.swift',
      '      type: file',
      `      external-contents: ${external}`,
      '',
    ].join('\n')
  );
  const object = path.join(root, 'StripeSdkEmitter.o');
  const sdk = spawnSync(
    'xcrun',
    ['--sdk', 'iphonesimulator', '--show-sdk-path'],
    { encoding: 'utf8' }
  );
  assert.equal(sdk.status, 0, sdk.stderr);
  const compiled = spawnSync(
    'xcrun',
    [
      'swiftc',
      '-sdk',
      sdk.stdout.trim(),
      '-target',
      'arm64-apple-ios15.1-simulator',
      '-vfsoverlay',
      overlay,
      '-profile-generate',
      '-profile-coverage-mapping',
      '-c',
      source,
      '-o',
      object,
    ],
    { encoding: 'utf8' }
  );
  assert.equal(compiled.status, 0, compiled.stderr);
  const report = coverageReport(profile, object);
  assert.match(report, new RegExp(escapeRegExp(source)));
  assert.equal(report.includes(`${path.sep}anchors${path.sep}`), false);
  const symbols = spawnSync('nm', [object], { encoding: 'utf8' });
  assert.equal(symbols.status, 0, symbols.stderr);
  assert.match(symbols.stdout, /stripeRnCoverageAnchor/);
});

test('example Podfile routes Debug Stripe pods through the coverage helper', () => {
  const podfile = fs.readFileSync(
    path.join(repoRoot, 'example/ios/Podfile'),
    'utf8'
  );
  assert.match(
    podfile,
    /require File\.expand_path\('\.\.\/\.\.\/scripts\/ios-unit-coverage', __dir__\)/
  );
  assert.match(
    podfile,
    /stripe_ios_unit_coverage!\(installer, File\.expand_path\('\.\.\/\.\.', __dir__\)\)/
  );

  const fixture = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), 'ios-cov-podfile-'))
  );
  const emitter = path.join(
    fixture,
    'packages/payments/ios/StripeSdkEmitter.swift'
  );
  const holder = path.join(
    fixture,
    'packages/core/ios/StripeClientHolder.swift'
  );
  fs.mkdirSync(path.dirname(emitter), { recursive: true });
  fs.mkdirSync(path.dirname(holder), { recursive: true });
  fs.writeFileSync(emitter, 'protocol Emitter {}');
  fs.writeFileSync(holder, 'final class Holder {}\n');
  const sandbox = path.join(fixture, 'Pods');
  const script = path.join(fixture, 'run.rb');
  fs.writeFileSync(
    script,
    `require 'json'
require ${JSON.stringify(path.join(repoRoot, 'scripts/ios-unit-coverage.rb'))}
Config = Struct.new(:name, :build_settings)
Target = Struct.new(:name, :build_configurations)
targets = %w[stripe-react-native stripe-react-native-core stripe-react-native-payments RNCAsyncStorage].map do |name|
  Target.new(name, [
    Config.new('Debug', { 'OTHER_SWIFT_FLAGS' => '-DORIGINAL' }),
    Config.new('Release', { 'OTHER_SWIFT_FLAGS' => '-DORIGINAL' }),
  ])
end
installer = Struct.new(:sandbox, :pods_project).new(
  Struct.new(:root).new(ARGV.fetch(0)),
  Struct.new(:targets).new(targets)
)
stripe_ios_unit_coverage!(installer, ARGV.fetch(1))
puts JSON.generate(targets.to_h { |t| [t.name, t.build_configurations.to_h { |c| [c.name, c.build_settings] }] })
`
  );
  const ran = spawnSync('ruby', [script, sandbox, fixture], {
    encoding: 'utf8',
  });
  assert.equal(ran.status, 0, ran.stderr);

  const anchors = path.join(sandbox, 'StripeCoverageAnchors');
  const overlay = path.join(anchors, 'overlay.yaml');
  const original = { OTHER_SWIFT_FLAGS: '-DORIGINAL' };
  const coverage = {
    CC: path.join(fixture, 'scripts/ios-unit-coverage-clang.sh'),
    CLANG_ENABLE_EXPLICIT_MODULES: 'NO',
    SWIFT_ENABLE_EXPLICIT_MODULES: 'NO',
    OTHER_SWIFT_FLAGS: `$(inherited) -vfsoverlay ${overlay}`,
  };
  assert.deepEqual(JSON.parse(ran.stdout), {
    'stripe-react-native': { Debug: coverage, Release: original },
    'stripe-react-native-core': { Debug: coverage, Release: original },
    'stripe-react-native-payments': { Debug: coverage, Release: original },
    'RNCAsyncStorage': { Debug: original, Release: original },
  });
  assert.equal(
    fs.readFileSync(path.join(anchors, 'StripeSdkEmitter.swift'), 'utf8'),
    'protocol Emitter {}\n\n@used\nfunc stripeRnCoverageAnchor_StripeSdkEmitter() {}\n'
  );
  assert.equal(
    fs.readFileSync(path.join(anchors, 'StripeClientHolder.swift'), 'utf8'),
    'final class Holder {}\n\n@used\nfunc stripeRnCoverageAnchor_StripeClientHolder() {}\n'
  );
  assert.equal(
    fs.readFileSync(overlay, 'utf8'),
    [
      'version: 0',
      'roots:',
      `  - name: ${path.dirname(emitter)}`,
      '    type: directory',
      '    contents:',
      '    - name: StripeSdkEmitter.swift',
      '      type: file',
      `      external-contents: ${path.join(anchors, 'StripeSdkEmitter.swift')}`,
      `  - name: ${path.dirname(holder)}`,
      '    type: directory',
      '    contents:',
      '    - name: StripeClientHolder.swift',
      '      type: file',
      `      external-contents: ${path.join(anchors, 'StripeClientHolder.swift')}`,
      '',
    ].join('\n')
  );
});

test('example Podfile repairs React and React-Core public headers from one react-native index', () => {
  const podfile = fs.readFileSync(
    path.join(repoRoot, 'example/ios/Podfile'),
    'utf8'
  );
  const repairStart = podfile.indexOf('# RCTAssert.h has no include guard');
  assert.notEqual(repairStart, -1);
  const repairEnd = podfile.indexOf('\n  end,', repairStart);
  assert.notEqual(repairEnd, -1);
  const repair = podfile.slice(repairStart, repairEnd);
  const indexGlob = repair.indexOf(
    "Dir.glob(File.join(react_native, '**', '*.{h,hpp}'))"
  );
  const namespaces = repair.indexOf('%w[React React-Core]');
  assert.ok(indexGlob !== -1 && namespaces !== -1 && indexGlob < namespaces);
  assert.equal(
    repair.slice(namespaces).includes('Dir.glob(File.join(react_native'),
    false
  );
  assert.match(repair, /next unless File\.file\?\(candidate\)/);
  assert.match(repair, /react_native_files\[base\]/);
  assert.match(
    repair,
    /real&\.start_with\?\(react_native \+ File::SEPARATOR\)/
  );
  assert.match(repair, /FileUtils\.compare_file\(candidate, real\)/);
  assert.match(repair, /source \|\|= matches\.first if matches\.length == 1/);
  assert.match(
    repair,
    /Pathname\.new\(source\)\.relative_path_from\(Pathname\.new\(File\.dirname\(entry\)\)\)/
  );
  assert.match(repair, /FileUtils\.ln_sf\(relative, entry\)/);

  const executable = repair.slice(
    repair.indexOf(
      "react_native = File.expand_path('../node_modules/react-native', __dir__)"
    )
  );
  const fixture = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), 'ios-headers-'))
  );
  const iosDir = path.join(fixture, 'example/ios');
  const reactNative = path.join(fixture, 'example/node_modules/react-native');
  const headers = path.join(fixture, 'Pods/Headers/Public');
  fs.mkdirSync(iosDir, { recursive: true });
  const write = (rel, contents) => {
    const full = path.join(reactNative, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, contents);
    return full;
  };
  const assertA = write('Libraries/Assert/RCTAssert.h', 'assert-a\n');
  write('Libraries/Other/RCTAssert.h', 'assert-b\n');
  const unique = write('Libraries/Unique/RCTUnique.h', 'unique\n');
  const already = write('React/Already.h', 'already\n');
  write('dup/RCTAmbiguous.h', 'x\n');
  write('dup2/RCTAmbiguous.h', 'y\n');
  const nested = write('Libraries/Nested/Nested.h', 'nested\n');
  const broken = write('Libraries/Broken/Broken.h', 'broken\n');
  const core = write('ReactCommon/RCTCore.h', 'core\n');
  write('ReactCommon/Yoga.h', 'yoga-source\n');
  write('Libraries/Impl/RCTImpl.mm', 'impl\n');

  const header = (namespace, name) => {
    const full = path.join(headers, namespace, name);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    return full;
  };
  const copiedAssert = header('React', 'RCTAssert.h');
  fs.writeFileSync(copiedAssert, 'assert-a\n');
  const kept = header('React', 'Already.h');
  fs.symlinkSync(already, kept);
  const uniqueHeader = header('React', 'RCTUnique.h');
  fs.writeFileSync(uniqueHeader, 'different\n');
  const ambiguous = header('React', 'RCTAmbiguous.h');
  fs.writeFileSync(ambiguous, 'z\n');
  const nestedHeader = header('React', path.join('subdir', 'Nested.h'));
  fs.writeFileSync(nestedHeader, 'different\n');
  const brokenHeader = header('React', 'Broken.h');
  fs.symlinkSync(path.join(fixture, 'missing', 'Broken.h'), brokenHeader);
  fs.mkdirSync(header('React', 'subdir'), { recursive: true });
  const coreHeader = header('React-Core', 'RCTCore.h');
  fs.writeFileSync(coreHeader, 'nope\n');
  const impl = header('React', 'RCTImpl.mm');
  fs.writeFileSync(impl, 'other\n');
  const yoga = header('Yoga', 'Yoga.h');
  fs.writeFileSync(yoga, 'yoga\n');

  const script = path.join(iosDir, 'repair.rb');
  fs.writeFileSync(
    script,
    [
      "require 'fileutils'",
      "require 'pathname'",
      'module StripeCcache; def self.apply(_installer); end; end',
      'installer = Struct.new(:sandbox, :pods_project).new(Struct.new(:root).new(ARGV.fetch(0)), Struct.new(:targets).new([]))',
      executable,
      '',
    ].join('\n')
  );
  const ran = spawnSync('ruby', [script, path.join(fixture, 'Pods')], {
    encoding: 'utf8',
  });
  assert.equal(ran.status, 0, ran.stderr);

  const linkTo = (entry, source) => {
    const link = fs.readlinkSync(entry);
    assert.equal(path.isAbsolute(link), false);
    assert.equal(fs.realpathSync(entry), fs.realpathSync(source));
  };
  linkTo(copiedAssert, assertA);
  linkTo(uniqueHeader, unique);
  linkTo(nestedHeader, nested);
  linkTo(brokenHeader, broken);
  linkTo(coreHeader, core);
  assert.equal(fs.readlinkSync(kept), already);
  assert.equal(fs.lstatSync(ambiguous).isSymbolicLink(), false);
  assert.equal(fs.readFileSync(ambiguous, 'utf8'), 'z\n');
  assert.equal(fs.lstatSync(impl).isSymbolicLink(), false);
  assert.equal(fs.lstatSync(yoga).isSymbolicLink(), false);
  assert.equal(fs.readFileSync(yoga, 'utf8'), 'yoga\n');
  assert.equal(
    fs.statSync(path.join(headers, 'React/subdir')).isDirectory(),
    true
  );
});
