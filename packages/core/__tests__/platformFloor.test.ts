import fs from 'fs';
import path from 'path';
import {
  ANDROID_MIN_SDK,
  IOS_DEPLOYMENT_TARGET,
  rejectDisabledNewArchitecture,
} from '../src';

const repoRoot = path.join(__dirname, '..', '..', '..');

function readRepo(relativePath: string): string {
  return fs.readFileSync(path.join(repoRoot, relativePath), 'utf8');
}

function liveClosure(source: string, header: string): string {
  const lines = source.split('\n');
  const headerIndex = lines.findIndex(
    (line) => !line.trim().startsWith('//') && line.includes(header)
  );
  if (headerIndex < 0) {
    throw new Error(`missing ${header}`);
  }
  const fromHeader = lines.slice(headerIndex).join('\n');
  const open = fromHeader.indexOf('{');
  if (open < 0) {
    throw new Error(`unclosed ${header}`);
  }
  let depth = 0;
  let end = -1;
  for (let index = open; index < fromHeader.length; index += 1) {
    const char = fromHeader[index];
    if (char === '{') {
      depth += 1;
    } else if (char === '}') {
      depth -= 1;
      if (depth === 0) {
        end = index;
        break;
      }
    }
  }
  if (end < 0) {
    throw new Error(`unclosed ${header}`);
  }
  return fromHeader
    .slice(open, end + 1)
    .split('\n')
    .map((line) => {
      const comment = line.indexOf('//');
      return comment < 0 ? line : line.slice(0, comment);
    })
    .join('\n');
}

describe('native platform floor', () => {
  it('requires Android minSdk 24 and iOS 15.0', () => {
    expect(ANDROID_MIN_SDK).toBe(24);
    expect(IOS_DEPLOYMENT_TARGET).toBe('15.0');
    expect(readRepo('android/gradle.properties')).toContain(
      `StripeSdk_minSdkVersion=${ANDROID_MIN_SDK}`
    );
    expect(readRepo('example/rnt-package/android/build.gradle')).toContain(
      `minSdkVersion getExtOrDefault('minSdkVersion', ${ANDROID_MIN_SDK})`
    );
    expect(readRepo('stripe-react-native.podspec')).toContain(
      `s.platforms    = { ios: '${IOS_DEPLOYMENT_TARGET}' }`
    );
    const examplePlatform = readRepo('example/ios/Podfile').match(
      /platform :ios, '(\d+(?:\.\d+)?)'/
    );
    expect(examplePlatform).not.toBeNull();
    expect(
      Number.parseFloat(examplePlatform?.[1] ?? '0')
    ).toBeGreaterThanOrEqual(Number.parseFloat(IOS_DEPLOYMENT_TARGET));
  });

  it('wires stripeMinSdk into the Android library build', () => {
    const gradle = readRepo('android/build.gradle');
    expect(gradle).toContain(
      'apply from: file("$projectDir/stripeMinSdk.gradle")'
    );
  });

  it('wires the new-architecture guard into the Android library build', () => {
    const gradle = readRepo('android/build.gradle');
    expect(gradle).toContain(
      'apply from: file("$projectDir/requireNewArchitecture.gradle")'
    );
  });

  it('rejects a disabled new architecture', () => {
    expect(() => rejectDisabledNewArchitecture(true)).not.toThrow();
    expect(() => rejectDisabledNewArchitecture(false)).toThrow(
      'stripe-react-native requires the React Native new architecture. Set newArchEnabled=true in android/gradle.properties and RCT_NEW_ARCH_ENABLED=1 in your Podfile.'
    );
  });

  it('registers verifyPlatformFloor and runs it in Bitrise unit-test-android', () => {
    const gradle = readRepo('android/build.gradle');
    const registered = gradle
      .split('\n')
      .filter((line) => !line.trim().startsWith('//'))
      .some((line) => line.includes('tasks.register("verifyPlatformFloor")'));
    expect(registered).toBe(true);

    const task = liveClosure(gradle, 'tasks.register("verifyPlatformFloor")');
    expect(task).toMatch(
      /if \(resolvedApi == null \|\| resolvedApi < floor\) \{\s*throw new GradleException\("stripe-react-native library minSdk \$\{resolvedApi\} is below StripeSdk_minSdkVersion \$\{floor\}"\)/
    );
    expect(task.match(/runFixture\(/g)).toHaveLength(2);
    expect(task).toContain(
      'requireZero(scenario(minSdkScenarios, "min-sdk-ext-28")'
    );
    expect(task).toContain(
      'requireZero(scenario(minSdkScenarios, "min-sdk-absent")'
    );
    expect(task).toContain(
      'requireFailure(scenario(minSdkScenarios, "min-sdk-low-21")'
    );
    expect(task).toContain(
      'requireFailure(scenario(newArchScenarios, "new-arch-disabled")'
    );
    expect(task).toContain(
      'requireZero(scenario(newArchScenarios, "new-arch-enabled")'
    );
    expect(task).toContain(
      'requireZero(scenario(newArchScenarios, "react-new-arch-enabled")'
    );

    const bitrise = readRepo('bitrise.yml');
    const start = bitrise.indexOf('\n  unit-test-android:\n');
    expect(start).toBeGreaterThanOrEqual(0);
    const next = bitrise.slice(start + 1).search(/\n {2}[^ \n]/);
    const workflow = bitrise.slice(
      start,
      next < 0 ? undefined : start + 1 + next
    );
    expect(workflow).toMatch(
      /title: Verify Android Platform Floor[\s\S]*?cd "\$BITRISE_SOURCE_DIR\/example\/android"\n\s*\.\/gradlew :stripe_stripe-react-native:verifyPlatformFloor\n/
    );
  });
});
