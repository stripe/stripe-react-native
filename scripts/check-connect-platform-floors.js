#!/usr/bin/env node
/**
 * Fail when the generated example-stripe-connect native projects sit below
 * the Connect app floors: iOS deployment target 15, Android minSdk 24.
 *
 * Reads the Connect app after `expo prebuild`. This is not the SDK
 * Android platform-floor Gradle task.
 */
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const IOS_FLOOR = 15;
const ANDROID_FLOOR = 24;

function fail(message) {
  console.error(message);
  process.exit(1);
}

function parseArgs(argv) {
  const args = { appDir: null, platform: 'all' };
  for (let i = 2; i < argv.length; i += 1) {
    if (argv[i] === '--app-dir') {
      args.appDir = argv[i + 1];
      i += 1;
    } else if (argv[i] === '--platform') {
      args.platform = argv[i + 1];
      i += 1;
    } else {
      fail(`Unknown argument: ${argv[i]}`);
    }
  }
  if (!args.appDir) {
    fail(
      'Usage: check-connect-platform-floors.js --app-dir <example-stripe-connect> [--platform ios|android|all]'
    );
  }
  if (!['ios', 'android', 'all'].includes(args.platform)) {
    fail(`Unknown platform: ${args.platform}`);
  }
  return args;
}

function findAppPbxproj(iosDir) {
  if (!fs.existsSync(iosDir)) {
    fail(
      `Missing generated iOS project at ${iosDir}. Run expo prebuild first.`
    );
  }
  const matches = fs
    .readdirSync(iosDir)
    .filter((name) => name.endsWith('.xcodeproj'))
    .map((name) => path.join(iosDir, name, 'project.pbxproj'))
    .filter((file) => fs.existsSync(file));
  if (matches.length !== 1) {
    fail(
      `Expected one Connect app xcodeproj under ${iosDir}, found ${matches.length}.`
    );
  }
  return matches[0];
}

function readIosDeploymentTarget(appDir) {
  const pbxproj = findAppPbxproj(path.join(appDir, 'ios'));
  const text = fs.readFileSync(pbxproj, 'utf8');
  const values = [
    ...text.matchAll(/IPHONEOS_DEPLOYMENT_TARGET = ([0-9.]+);/g),
  ].map((match) => match[1]);
  if (values.length === 0) {
    fail(`No IPHONEOS_DEPLOYMENT_TARGET in ${pbxproj}.`);
  }
  const numeric = values.map((value) => Number.parseFloat(value));
  if (numeric.some((value) => Number.isNaN(value))) {
    fail(
      `Unreadable IPHONEOS_DEPLOYMENT_TARGET in ${pbxproj}: ${values.join(', ')}`
    );
  }
  return { file: pbxproj, value: Math.min(...numeric), raw: values };
}

function readAndroidMinSdk(appDir) {
  const androidDir = path.join(appDir, 'android');
  const gradlew = path.join(androidDir, 'gradlew');
  const appGradle = path.join(androidDir, 'app', 'build.gradle');
  if (!fs.existsSync(gradlew) || !fs.existsSync(appGradle)) {
    fail(
      `Missing generated Android project at ${androidDir}. Run expo prebuild first.`
    );
  }

  const initScript = `
allprojects {
  afterEvaluate { project ->
    if (project.path == ':app' && project.hasProperty('android')) {
      println 'CONNECT_APP_MIN_SDK=' + project.android.defaultConfig.minSdkVersion.apiLevel
    }
  }
}
`;
  const initPath = path.join(androidDir, '.connect-min-sdk.init.gradle');
  fs.writeFileSync(initPath, initScript);
  try {
    const result = spawnSync('./gradlew', ['-q', '-I', initPath, ':app:help'], {
      cwd: androidDir,
      encoding: 'utf8',
      env: process.env,
    });
    const output = `${result.stdout || ''}\n${result.stderr || ''}`;
    if (result.status !== 0) {
      fail(
        `Could not read the Connect app minSdk from the generated Android project.\n${output}`
      );
    }
    const match = output.match(/CONNECT_APP_MIN_SDK=(\d+)/);
    if (!match) {
      fail(
        `Generated Android project did not report CONNECT_APP_MIN_SDK.\n${output}`
      );
    }
    return { file: appGradle, value: Number.parseInt(match[1], 10) };
  } finally {
    fs.rmSync(initPath, { force: true });
  }
}

function main() {
  const args = parseArgs(process.argv);
  const appDir = path.resolve(args.appDir);
  const checkIos = args.platform === 'ios' || args.platform === 'all';
  const checkAndroid = args.platform === 'android' || args.platform === 'all';

  if (checkIos) {
    const ios = readIosDeploymentTarget(appDir);
    console.log(
      `Connect iOS deployment target ${ios.value} (floor ${IOS_FLOOR}) from ${ios.file}`
    );
    if (ios.value < IOS_FLOOR) {
      fail(
        `Connect iOS deployment target ${ios.value} is below the iOS ${IOS_FLOOR} floor.`
      );
    }
  }

  if (checkAndroid) {
    const android = readAndroidMinSdk(appDir);
    console.log(
      `Connect Android minSdk ${android.value} (floor ${ANDROID_FLOOR}) from ${android.file}`
    );
    if (android.value < ANDROID_FLOOR) {
      fail(
        `Connect Android minSdk ${android.value} is below the Android ${ANDROID_FLOOR} floor.`
      );
    }
  }
}

main();
