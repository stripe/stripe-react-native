import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

const repoRoot = path.join(__dirname, '..', '..', '..');

function readRepo(relativePath: string): string {
  return fs.readFileSync(path.join(repoRoot, relativePath), 'utf8');
}

function loadPodspecFarEnoughToDefineStripeSPM(
  podspecPath: string,
  cwd: string
): void {
  const script = [
    "ENV['RCT_NEW_ARCH_ENABLED'] = '0'",
    'begin',
    '  load ARGV[0]',
    'rescue => e',
    "  unless e.message.include?('requires the React Native new architecture')",
    '    abort("load failed: #{e.class}: #{e.message}")',
    '  end',
    'end',
    "abort('StripeSPM was not defined') unless defined?(StripeSPM)",
  ].join('\n');
  execFileSync('ruby', ['-e', script, podspecPath], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

const corePackage = JSON.parse(readRepo('packages/core/package.json')) as {
  files: string[];
  peerDependencies: Record<string, string>;
  codegenConfig: {
    name: string;
    type: string;
    jsSrcsDir: string;
    android: { javaPackageName: string };
  };
};

describe('core native module', () => {
  it('publishes the podspec, Android library, and codegen spec', () => {
    expect(corePackage.files).toEqual(
      expect.arrayContaining([
        'src/specs',
        'android',
        'ios',
        'stripe-react-native-core.podspec',
        'stripe_spm.rb',
        'stripe_spm_link.sh',
      ])
    );
    expect(corePackage.peerDependencies['react-native']).toBe('>=0.82.0');
    expect(corePackage.peerDependencies.expo).toBeUndefined();
    expect(corePackage.codegenConfig).toEqual({
      name: 'rnstripecore',
      type: 'modules',
      jsSrcsDir: 'src/specs',
      android: { javaPackageName: 'com.reactnativestripe.core' },
    });
  });

  it('calls initialise and createRadarSession through the StripeSdk TurboModule', async () => {
    const initialise = jest.fn(async () => undefined);
    const createRadarSession = jest.fn(async () => ({ id: 'rse_spec' }));
    let getEnforcing: jest.SpyInstance;
    let spec: {
      initialise: (params: object) => Promise<void>;
      createRadarSession: (client?: object | null) => Promise<{ id: string }>;
    };
    jest.isolateModules(() => {
      const { TurboModuleRegistry } = require('react-native');
      getEnforcing = jest
        .spyOn(TurboModuleRegistry, 'getEnforcing')
        .mockImplementation((name) => {
          if (name !== 'StripeSdk') {
            throw new Error(`unexpected module ${name}`);
          }
          return { initialise, createRadarSession };
        });
      spec = require('../src/specs/NativeStripeCoreSdkModule').default;
    });
    const params = {
      publishableKey: 'pk_test_spec',
      appInfo: {
        name: 'spec',
        version: '0.0.0',
        url: 'https://example.com',
      },
    };
    await spec!.initialise(params);
    const client = {
      publishableKey: 'pk_test_spec_call',
      stripeAccountId: 'acct_spec',
    };
    await expect(spec!.createRadarSession(client)).resolves.toEqual({
      id: 'rse_spec',
    });
    expect(getEnforcing!).toHaveBeenCalledWith('StripeSdk');
    expect(initialise).toHaveBeenCalledWith(params);
    expect(createRadarSession).toHaveBeenCalledWith(client);
  });

  it('keeps the core pod on iOS 15, the new architecture, and StripePayments', () => {
    const podspec = readRepo('packages/core/stripe-react-native-core.podspec');
    expect(podspec).toContain("s.platforms    = { :ios => '15.0' }");
    expect(podspec).toContain("'ios/StripeCoreSdk.h'");
    expect(podspec).toContain("'ios/StripeCoreSdk.mm'");
    expect(podspec).toContain("'ios/StripeSdkModule.swift'");
    expect(podspec).toContain("'ios/StripeClientHolder.swift'");
    expect(podspec).toContain("'ios/ProcessClientGuard.swift'");
    expect(podspec).toContain("'ios/ThreeDSecureMapper.swift'");
    expect(podspec).toContain("products: ['StripePayments']");
    expect(podspec).toContain("require_relative 'stripe_spm'");
    expect(podspec).not.toContain('stripe_spm_activate!');
    expect(podspec).not.toContain('CORE_PRODUCTS');
    expect(podspec).not.toContain('StripePaymentsUI');
    expect(podspec).not.toContain("'StripeCore'");
    expect(podspec).toContain("s.dependency 'StripePayments', stripe_version");
    for (const forbidden of [
      "s.dependency 'StripePaymentSheet'",
      "s.dependency 'StripeFinancialConnections'",
      "s.dependency 'StripeApplePay'",
      "s.dependency 'StripeCryptoOnramp'",
    ]) {
      expect(podspec).not.toContain(forbidden);
    }
    expect(podspec).toContain(
      readRepo('stripe-react-native.podspec').match(
        /stripe_version = '([^']+)'/
      )?.[1]
    );

    let podspecError = '';
    try {
      execFileSync(
        'ruby',
        [
          '-e',
          "ENV['RCT_NEW_ARCH_ENABLED'] = '0'; load 'packages/core/stripe-react-native-core.podspec'",
        ],
        { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
      );
      throw new Error('core podspec loaded with the new architecture disabled');
    } catch (error) {
      const failed = error as {
        status?: number;
        stderr?: string;
        message?: string;
      };
      if (
        failed.message ===
        'core podspec loaded with the new architecture disabled'
      ) {
        throw error;
      }
      expect(failed.status).not.toBe(0);
      podspecError = failed.stderr ?? '';
    }
    expect(podspecError).toContain(
      'stripe-react-native-core requires the React Native new architecture. Use RCT_NEW_ARCH_ENABLED=1 in your Podfile.'
    );
  });

  it('loads StripeSPM from an installed core package with no repo-root helper', () => {
    const appRoot = fs.mkdtempSync(
      path.join(os.tmpdir(), 'stripe-rn-core-podspec-')
    );
    try {
      const coreDir = path.join(
        appRoot,
        'node_modules',
        '@stripe',
        'react-native-core'
      );
      const umbrellaDir = path.join(
        appRoot,
        'node_modules',
        '@stripe',
        'stripe-react-native'
      );
      fs.mkdirSync(coreDir, { recursive: true });
      fs.mkdirSync(umbrellaDir, { recursive: true });
      fs.copyFileSync(
        path.join(repoRoot, 'packages/core/stripe-react-native-core.podspec'),
        path.join(coreDir, 'stripe-react-native-core.podspec')
      );
      fs.copyFileSync(
        path.join(repoRoot, 'packages/core/stripe_spm.rb'),
        path.join(coreDir, 'stripe_spm.rb')
      );
      fs.copyFileSync(
        path.join(repoRoot, 'packages/core/package.json'),
        path.join(coreDir, 'package.json')
      );
      fs.copyFileSync(
        path.join(repoRoot, 'stripe-react-native.podspec'),
        path.join(umbrellaDir, 'stripe-react-native.podspec')
      );
      fs.copyFileSync(
        path.join(repoRoot, 'package.json'),
        path.join(umbrellaDir, 'package.json')
      );
      const iosDir = path.join(appRoot, 'ios');
      fs.mkdirSync(iosDir);

      loadPodspecFarEnoughToDefineStripeSPM(
        path.join(coreDir, 'stripe-react-native-core.podspec'),
        iosDir
      );
      loadPodspecFarEnoughToDefineStripeSPM(
        path.join(umbrellaDir, 'stripe-react-native.podspec'),
        iosDir
      );
    } finally {
      fs.rmSync(appRoot, { recursive: true, force: true });
    }
  });

  it('fails the umbrella podspec when core is not installed beside it', () => {
    const appRoot = fs.mkdtempSync(
      path.join(os.tmpdir(), 'stripe-rn-umbrella-missing-core-')
    );
    try {
      const umbrellaDir = path.join(
        appRoot,
        'node_modules',
        '@stripe',
        'stripe-react-native'
      );
      fs.mkdirSync(umbrellaDir, { recursive: true });
      fs.copyFileSync(
        path.join(repoRoot, 'stripe-react-native.podspec'),
        path.join(umbrellaDir, 'stripe-react-native.podspec')
      );
      fs.copyFileSync(
        path.join(repoRoot, 'package.json'),
        path.join(umbrellaDir, 'package.json')
      );
      const iosDir = path.join(appRoot, 'ios');
      fs.mkdirSync(iosDir);
      let stderr = '';
      try {
        loadPodspecFarEnoughToDefineStripeSPM(
          path.join(umbrellaDir, 'stripe-react-native.podspec'),
          iosDir
        );
        throw new Error('umbrella podspec loaded without core installed');
      } catch (error) {
        const failed = error as { message?: string; stderr?: string };
        if (
          failed.message === 'umbrella podspec loaded without core installed'
        ) {
          throw error;
        }
        stderr = failed.stderr ?? failed.message ?? '';
      }
      expect(stderr).toContain('could not resolve @stripe/react-native-core');
    } finally {
      fs.rmSync(appRoot, { recursive: true, force: true });
    }
  });

  it('loads StripeSPM from the monorepo example install path', () => {
    loadPodspecFarEnoughToDefineStripeSPM(
      path.join(
        repoRoot,
        'example/node_modules/@stripe/react-native-core/stripe-react-native-core.podspec'
      ),
      path.join(repoRoot, 'example/ios')
    );
    loadPodspecFarEnoughToDefineStripeSPM(
      path.join(repoRoot, 'stripe-react-native.podspec'),
      path.join(repoRoot, 'example/ios')
    );
  });

  it('builds the Android library from the new sources against payments-core at minSdk 24', () => {
    const gradle = readRepo('packages/core/android/build.gradle');
    expect(gradle).toContain('def libraryMinSdk = 24');
    expect(gradle).toContain('minSdkVersion configuredMinSdk');
    expect(gradle).toContain(
      'throw new GradleException("stripe-react-native-core requires the React Native new architecture. Set newArchEnabled=true in android/gradle.properties.")'
    );
    expect(gradle).toContain(
      'throw new GradleException("stripe-react-native-core requires Android minSdk ${libraryMinSdk} or higher (configured ${configuredMinSdk}). Raise minSdkVersion in your app.")'
    );
    expect(gradle).toContain('java.srcDirs = ["src/main/java"]');
    expect(gradle).toContain(
      'implementation "com.stripe:payments-core:${stripeVersion}"'
    );
    const stripeVersion = readRepo('android/gradle.properties').match(
      /StripeSdk_stripeVersion=(.+)/
    )?.[1];
    expect(stripeVersion).toBeTruthy();
    expect(gradle).toContain(`?: "${stripeVersion}"`);
    for (const forbidden of [
      'com.stripe:stripe-android',
      'paymentsheet',
      'financial-connections',
      'crypto-onramp',
    ]) {
      expect(gradle).not.toContain(forbidden);
    }

    const kotlinSources = [
      'packages/core/android/src/main/java/com/reactnativestripe/core/StripeSdkModule.kt',
      'packages/core/android/src/main/java/com/reactnativestripe/core/StripeClientHolder.kt',
      'packages/core/android/src/main/java/com/reactnativestripe/core/ThreeDSecureMapper.kt',
    ];
    for (const source of kotlinSources) {
      expect(fs.existsSync(path.join(repoRoot, source))).toBe(true);
    }
    expect(readRepo(kotlinSources[2])).not.toContain('paymentsheet');
    expect(
      readRepo('packages/core/ios/ThreeDSecureMapper.swift')
    ).not.toContain('StripePaymentSheet');
  });
});

describe('payments TurboModule', () => {
  it('binds StripePayments without initialise or createRadarSession', () => {
    const paymentsModule = { confirmPayment: jest.fn() };
    let getEnforcing: jest.SpyInstance;
    let spec: typeof import('../../../src/specs/NativeStripeSdkModule').default;
    jest.isolateModules(() => {
      const { TurboModuleRegistry } = require('react-native');
      getEnforcing = jest
        .spyOn(TurboModuleRegistry, 'getEnforcing')
        .mockImplementation((name) => {
          if (name !== 'StripeUnextracted') {
            throw new Error(`unexpected module ${name}`);
          }
          return paymentsModule;
        });
      spec = require('../../../src/specs/NativeStripeSdkModule').default;
    });
    expect(getEnforcing!.mock.calls).toEqual([['StripeUnextracted']]);
    expect(spec!).toBe(paymentsModule);
    // @ts-expect-error initialise lives on the StripeSdk core module
    expect(spec!.initialise).toBeUndefined();
    // @ts-expect-error createRadarSession lives on the StripeSdk core module
    expect(spec!.createRadarSession).toBeUndefined();
  });

  it('links the payments package to the core module', () => {
    const legacyModule = readRepo('ios/StripeSdk.mm');
    expect(legacyModule).toContain(`+ (NSString *)moduleName
{
  return @"StripeUnextracted";
}`);
    expect(legacyModule).not.toContain('RCT_EXPORT_MODULE(StripePayments)');
    expect(readRepo('android/build.gradle')).toContain(
      'implementation project(":stripe_react-native-core")'
    );
    expect(readRepo('stripe-react-native.podspec')).toContain(
      "core.dependency 'stripe-react-native-core'"
    );
  });
});
