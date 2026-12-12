import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { TurboModuleRegistry } from 'react-native';
import { FailedError, createStripeClient } from '@stripe/react-native-core';
import { collectFinancialConnectionsAccounts } from '../src';

const repoRoot = path.join(__dirname, '..', '..', '..');

function readRepo(relativePath: string): string {
  return fs.readFileSync(path.join(repoRoot, relativePath), 'utf8');
}

const libraryGradle = readRepo(
  'packages/financial-connections/android/build.gradle'
);

function gradleIndex(source: string): number {
  const index = libraryGradle.indexOf(source);
  expect(index).toBeGreaterThanOrEqual(0);
  return index;
}

const manifest = JSON.parse(
  readRepo('packages/financial-connections/package.json')
) as {
  dependencies: Record<string, string>;
  files: string[];
  peerDependencies: Record<string, string>;
  codegenConfig: {
    name: string;
    type: string;
    jsSrcsDir: string;
    android: { javaPackageName: string };
  };
};

describe('financial connections native module', () => {
  it('publishes the podspec, Android library, Expo plugin, and codegen spec', () => {
    expect(Object.keys(manifest.dependencies)).toEqual([
      '@stripe/react-native-core',
    ]);
    expect(manifest.files).toEqual(
      expect.arrayContaining([
        'src',
        'android/build.gradle',
        'android/src/main',
        'ios',
        'plugin',
        'app.plugin.js',
        'stripe-react-native-financial-connections.podspec',
      ])
    );
    expect(manifest.files).not.toContain('android');
    expect(manifest.peerDependencies['react-native']).toBe('>=0.82.0');
    expect(manifest.peerDependencies.expo).toBeUndefined();
    expect(manifest.codegenConfig).toEqual({
      name: 'rnstripefinancialconnections',
      type: 'modules',
      jsSrcsDir: 'src/specs',
      android: {
        javaPackageName: 'com.reactnativestripe.financialconnections',
      },
    });
    expect(manifest.codegenConfig.name).not.toBe('rnstripe');
    expect(manifest.codegenConfig.name).not.toBe('rnstripecore');
    expect(manifest.codegenConfig.name).not.toBe('rnstripepayments');
  });

  it('packs the Android library without test sources', () => {
    const stdout = execFileSync(
      'npm',
      ['pack', '--dry-run', '--json', '--ignore-scripts'],
      {
        cwd: path.join(repoRoot, 'packages/financial-connections'),
        encoding: 'utf8',
      }
    );
    const jsonStart = stdout.search(/^[ \t]*[[{]/m);
    const parsed = JSON.parse(stdout.slice(jsonStart)) as
      | Array<{ files?: { path: string }[] }>
      | Record<string, { files?: { path: string }[] }>;
    const report = Array.isArray(parsed) ? parsed[0] : Object.values(parsed)[0];
    const packed = (report?.files ?? []).map((file) => file.path);
    expect(packed).toEqual(
      expect.arrayContaining([
        'android/build.gradle',
        'android/src/main/java/com/reactnativestripe/financialconnections/FinancialConnectionsMappers.kt',
      ])
    );
    expect(
      packed.filter((file) =>
        /(^|\/)android\/src\/(test|androidTest|sharedTest)/.test(file)
      )
    ).toEqual([]);
  });

  it('rejects a bank-linking call with FailedError when StripeFinancialConnections is not linked', async () => {
    const missing =
      "TurboModuleRegistry.getEnforcing(...): 'StripeFinancialConnections' could not be found.";
    const getEnforcing = jest
      .spyOn(TurboModuleRegistry, 'getEnforcing')
      .mockImplementation((name) => {
        throw new Error(
          `TurboModuleRegistry.getEnforcing(...): '${name}' could not be found.`
        );
      });
    try {
      const failure = collectFinancialConnectionsAccounts(
        createStripeClient({ publishableKey: 'pk_test_unlinked' }),
        'fcsess_secret'
      );
      await expect(failure).rejects.toBeInstanceOf(FailedError);
      await expect(failure).rejects.toMatchObject({
        code: 'Failed',
        message: missing,
      });
      expect(getEnforcing).toHaveBeenCalledWith('StripeFinancialConnections');
    } finally {
      getEnforcing.mockRestore();
    }
  });

  it('matches core FRAMEWORK_SEARCH_PATHS in pod_target_xcconfig', () => {
    const corePodspec = readRepo(
      'packages/core/stripe-react-native-core.podspec'
    );
    const podspec = readRepo(
      'packages/financial-connections/stripe-react-native-financial-connections.podspec'
    );
    const corePaths = corePodspec.match(
      /'FRAMEWORK_SEARCH_PATHS'\s*=>\s*'([^']+)'/
    )?.[1];
    const paths = podspec.match(
      /'FRAMEWORK_SEARCH_PATHS'\s*=>\s*'([^']+)'/
    )?.[1];
    expect(corePaths).toBe(
      '$(inherited) $(SYMROOT)/$(CONFIGURATION)$(EFFECTIVE_PLATFORM_NAME)/PackageFrameworks'
    );
    expect(paths).toBe(corePaths);
  });

  it('keeps Financial Connections off the payments native modules', () => {
    const podspec = readRepo(
      'packages/financial-connections/stripe-react-native-financial-connections.podspec'
    );
    const gradle = readRepo(
      'packages/financial-connections/android/build.gradle'
    );
    const moduleSource = readRepo(
      'packages/financial-connections/ios/StripeFinancialConnectionsModule.mm'
    );
    expect(podspec).toContain("s.platforms    = { :ios => '15.0' }");
    expect(podspec).toContain("s.dependency 'stripe-react-native-core'");
    expect(podspec).toContain("products: ['StripeFinancialConnections']");
    expect(podspec).toContain(
      "s.dependency 'StripeFinancialConnections', stripe_version"
    );
    expect(podspec).not.toContain("s.dependency 'StripePayments'");
    expect(podspec).not.toMatch(/products:\s*\[[^\]]*StripePayments/);
    expect(podspec).toContain('StripeReactNativeFinancialConnections');
    expect(readRepo('packages/core/stripe_spm.rb'))
      .toContain(`CORE_PRODUCTS = %w[
    StripeIssuing
  ]`);
    expect(readRepo('stripe-react-native.podspec')).not.toContain(
      "core.dependency 'StripeFinancialConnections'"
    );
    expect(readRepo('android/build.gradle')).not.toContain(
      'com.stripe:financial-connections:'
    );
    for (const forbidden of [
      'StripePaymentSheet',
      'stripe-react-native-payments',
      'StripeApplePay',
      'payment-sheet',
    ]) {
      expect(podspec).not.toContain(forbidden);
      expect(gradle).not.toContain(forbidden);
    }
    expect(gradle).toContain('com.stripe:financial-connections:');
    expect(gradle).toContain(
      'implementation project(":stripe_react-native-core")'
    );
    expect(gradle).not.toContain('react-native-payments');
    expect(moduleSource).toContain(
      'RCT_EXPORT_MODULE(StripeFinancialConnections)'
    );
    expect(moduleSource).not.toContain('RCT_EXPORT_MODULE(StripeSdk)');
    expect(moduleSource).not.toContain('RCT_EXPORT_MODULE(StripePayments)');
    expect(
      readRepo(
        'packages/financial-connections/android/src/main/java/com/reactnativestripe/financialconnections/StripeFinancialConnectionsPackage.kt'
      )
    ).toContain('StripeFinancialConnectionsModule.NAME');
  });

  it('rejects the old architecture in the podspec', () => {
    let podspecError = '';
    try {
      execFileSync(
        'ruby',
        [
          '-e',
          "ENV['RCT_NEW_ARCH_ENABLED'] = '0'; load 'packages/financial-connections/stripe-react-native-financial-connections.podspec'",
        ],
        { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
      );
      throw new Error('podspec loaded with the new architecture disabled');
    } catch (error) {
      const failed = error as {
        status?: number;
        stderr?: string;
        message?: string;
      };
      if (
        failed.message === 'podspec loaded with the new architecture disabled'
      ) {
        throw error;
      }
      expect(failed.status).not.toBe(0);
      podspecError = failed.stderr ?? '';
    }
    expect(podspecError).toContain(
      'stripe-react-native-financial-connections requires the React Native new architecture. Use RCT_NEW_ARCH_ENABLED=1 in your Podfile.'
    );
  });

  it('rejects a disabled new architecture before the Android plugins apply', () => {
    const readFlag = gradleIndex(
      'def isNewArchitectureEnabled =\n' +
        '  project.findProperty("newArchEnabled")?.toString()?.toBoolean() ||\n' +
        '    project.findProperty("react.newArchEnabled")?.toString()?.toBoolean()\n'
    );
    const guard = gradleIndex(
      'if (!isNewArchitectureEnabled) {\n' +
        '  throw new GradleException("stripe-react-native-financial-connections requires the React Native new architecture. Set newArchEnabled=true in android/gradle.properties.")\n' +
        '}\n'
    );
    expect(readFlag).toBeLessThan(guard);
    const applyPlugin = gradleIndex('apply plugin: "com.android.library"');
    expect(guard).toBeLessThan(applyPlugin);
  });

  it('rejects an app minSdk below 24 before the Android plugins apply', () => {
    const floor = gradleIndex('def libraryMinSdk = 24\n');
    const configured = gradleIndex(
      'def configuredMinSdk = rootProject.ext.has("minSdkVersion")\n' +
        '  ? rootProject.ext.get("minSdkVersion").toString().toInteger()\n' +
        '  : libraryMinSdk\n'
    );
    const guard = gradleIndex(
      'if (configuredMinSdk < libraryMinSdk) {\n' +
        '  throw new GradleException("stripe-react-native-financial-connections requires Android minSdk ${libraryMinSdk} or higher (configured ${configuredMinSdk}). Raise minSdkVersion in your app.")\n' +
        '}\n'
    );
    expect(floor).toBeLessThan(configured);
    expect(configured).toBeLessThan(guard);
    const applyPlugin = gradleIndex('apply plugin: "com.android.library"');
    expect(guard).toBeLessThan(applyPlugin);
    expect(libraryGradle).toContain('    minSdkVersion configuredMinSdk\n');
  });

  it('marks the package ready for the gate once the native module is published', () => {
    const gate = JSON.parse(readRepo('tooling/package-gate/packages.json')) as {
      packages: Record<
        string,
        { status: string; expo?: { probe?: string; plugin?: unknown } }
      >;
    };
    const financialConnections =
      gate.packages['@stripe/react-native-financial-connections'];
    expect(financialConnections?.status).toBe('ready');
    expect(financialConnections?.expo?.probe).toBe(
      'probes/financial-connections.tsx'
    );
    expect(financialConnections?.expo?.plugin).toBe(
      '@stripe/react-native-financial-connections'
    );
    expect(
      fs.existsSync(
        path.join(
          repoRoot,
          'examples/expo-smoke/probes/financial-connections.tsx'
        )
      )
    ).toBe(true);
  });

  it('wires the example app at the Financial Connections package', () => {
    const settings = readRepo('example/android/settings.gradle');
    const findProject = settings.indexOf(
      'if (settings.findProject(financialConnectionsProjectPath) == null) {\n'
    );
    const projectDir = settings.indexOf(
      "\nproject(financialConnectionsProjectPath).projectDir = new File(settingsDir, '../../packages/financial-connections/android')\n"
    );
    expect(findProject).toBeGreaterThanOrEqual(0);
    expect(projectDir).toBeGreaterThan(settings.indexOf('\n}\n', findProject));
    expect(readRepo('example/ios/Podfile')).toContain(
      "pod 'stripe-react-native-financial-connections', path: '../../packages/financial-connections'"
    );
    expect(readRepo('example/package.json')).toContain(
      '"@stripe/react-native-financial-connections": "link:../packages/financial-connections"'
    );
  });
});
