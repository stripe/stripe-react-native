import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';

const repoRoot = path.join(__dirname, '..', '..', '..');

function readRepo(relativePath: string): string {
  return fs.readFileSync(path.join(repoRoot, relativePath), 'utf8');
}

const paymentsGuardFixture = path.join(__dirname, 'gradle', 'guards');

function runPaymentsGradle(properties: string[]): {
  status: number;
  output: string;
} {
  const gradlew = path.join(repoRoot, 'example/android/gradlew');
  try {
    const stdout = execFileSync(
      gradlew,
      [
        '-p',
        paymentsGuardFixture,
        ':payments:help',
        ...properties,
        '--console=plain',
      ],
      {
        cwd: repoRoot,
        encoding: 'utf8',
        env: process.env,
        stdio: ['ignore', 'pipe', 'pipe'],
        maxBuffer: 10 * 1024 * 1024,
      }
    );
    return { status: 0, output: stdout };
  } catch (error) {
    const failed = error as {
      status?: number;
      stdout?: string;
      stderr?: string;
    };
    return {
      status: failed.status ?? 1,
      output: `${failed.stdout ?? ''}\n${failed.stderr ?? ''}`,
    };
  }
}

const paymentsPackage = JSON.parse(
  readRepo('packages/payments/package.json')
) as {
  files: string[];
  peerDependencies: Record<string, string>;
  codegenConfig: {
    name: string;
    type: string;
    jsSrcsDir: string;
    android: { javaPackageName: string };
  };
};

function loadPodspec(env: Record<string, string | undefined>): string {
  const script = `
    require 'json'
    def install_modules_dependencies(spec); end
    class Recorder
      def initialize
        @attrs = {}
      end
      def method_missing(name, *args)
        if name.to_s.end_with?('=')
          @attrs[name.to_s.delete_suffix('=')] = args.first
        end
        self
      end
      def attrs
        @attrs
      end
    end
    module Pod
      class Spec
        def self.new
          spec = Recorder.new
          yield spec
          xcconfig = spec.attrs['pod_target_xcconfig'] || {}
          puts xcconfig['GCC_PREPROCESSOR_DEFINITIONS']
        end
      end
    end
    load 'packages/payments/stripe-react-native-payments.podspec'
  `;
  const childEnv = { ...process.env };
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) {
      delete childEnv[key];
    } else {
      childEnv[key] = value;
    }
  }
  return execFileSync('ruby', ['-e', script], {
    cwd: repoRoot,
    encoding: 'utf8',
    env: childEnv,
  });
}

describe('payments native module', () => {
  it('publishes the podspec, Android library, Expo plugin, and codegen spec', () => {
    expect(paymentsPackage.files).not.toContain('src/specs');
    expect(paymentsPackage.files).toEqual(
      expect.arrayContaining([
        'src',
        'android',
        'ios',
        'plugin',
        'app.plugin.js',
        'stripe-react-native-payments.podspec',
      ])
    );
    expect(paymentsPackage.peerDependencies['react-native']).toBe('>=0.82.0');
    expect(paymentsPackage.peerDependencies.expo).toBeUndefined();
    expect(paymentsPackage.codegenConfig).toEqual({
      name: 'rnstripepayments',
      type: 'modules',
      jsSrcsDir: 'src/specs',
      android: { javaPackageName: 'com.reactnativestripe.payments' },
    });
    expect(
      fs.existsSync(
        path.join(
          repoRoot,
          'packages/payments/src/specs/NativeStripeSdkModule.ts'
        )
      )
    ).toBe(false);
    expect(
      fs.existsSync(path.join(repoRoot, 'src/specs/NativeStripeSdkModule.ts'))
    ).toBe(true);
    const paymentsRoot = path.join(repoRoot, 'packages/payments');
    for (const relativeFile of [
      'packages/payments/src/CardField.tsx',
      'packages/payments/src/AuBECSDebitForm.tsx',
      'packages/payments/src/PlatformPayButton.tsx',
    ]) {
      const source = readRepo(relativeFile);
      for (const match of source.matchAll(/from\s+['"]([^'"]+)['"]/g)) {
        const specifier = match[1];
        if (specifier == null || !specifier.startsWith('.')) {
          continue;
        }
        const resolved = path.resolve(
          path.dirname(path.join(repoRoot, relativeFile)),
          specifier
        );
        expect(resolved.startsWith(`${paymentsRoot}${path.sep}`)).toBe(true);
      }
    }
  });

  it('calls isAvailable through the StripePayments TurboModule', async () => {
    const isAvailable = jest.fn(async () => true);
    let getEnforcing: jest.SpyInstance;
    let spec: { isAvailable: () => Promise<boolean> };
    jest.isolateModules(() => {
      const { TurboModuleRegistry } = require('react-native');
      getEnforcing = jest
        .spyOn(TurboModuleRegistry, 'getEnforcing')
        .mockImplementation((name) => {
          if (name !== 'StripePayments') {
            throw new Error(`unexpected module ${name}`);
          }
          return { isAvailable };
        });
      spec = require('../src/specs/NativeStripePaymentsModule').default;
    });
    await expect(spec!.isAvailable()).resolves.toBe(true);
    expect(getEnforcing!).toHaveBeenCalledWith('StripePayments');
    expect(isAvailable).toHaveBeenCalledWith();
  });

  it('keeps the payments pod on iOS 15 and the new architecture', () => {
    const podspec = readRepo(
      'packages/payments/stripe-react-native-payments.podspec'
    );
    expect(podspec).toContain("s.platforms    = { :ios => '15.0' }");
    expect(podspec).toContain("'ios/StripePaymentsModule.h'");
    expect(podspec).toContain("'ios/StripePaymentsModule.mm'");
    expect(podspec).toContain('StripeReactNativePayments');
    expect(podspec).not.toContain("'StripeCore'");
    expect(podspec).not.toContain('StripePaymentSheet');
    expect(podspec).not.toContain('kotlinOptions');

    let podspecError = '';
    try {
      execFileSync(
        'ruby',
        [
          '-e',
          "ENV['RCT_NEW_ARCH_ENABLED'] = '0'; load 'packages/payments/stripe-react-native-payments.podspec'",
        ],
        { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
      );
      throw new Error(
        'payments podspec loaded with the new architecture disabled'
      );
    } catch (error) {
      const failed = error as {
        status?: number;
        stderr?: string;
        message?: string;
      };
      if (
        failed.message ===
        'payments podspec loaded with the new architecture disabled'
      ) {
        throw error;
      }
      expect(failed.status).not.toBe(0);
      podspecError = failed.stderr ?? '';
    }
    expect(podspecError).toContain(
      'stripe-react-native-payments requires the React Native new architecture. Use RCT_NEW_ARCH_ENABLED=1 in your Podfile.'
    );
  });

  it('registers StripePayments on its own and skips registration beside the legacy module', () => {
    const standalone = loadPodspec({
      RCT_NEW_ARCH_ENABLED: '1',
      STRIPE_LEGACY_PAYMENTS_MODULE: undefined,
    });
    expect(standalone.trim()).toBe('$(inherited)');

    const besideLegacy = loadPodspec({
      RCT_NEW_ARCH_ENABLED: '1',
      STRIPE_LEGACY_PAYMENTS_MODULE: '1',
    });
    expect(besideLegacy.trim()).toBe(
      '$(inherited) STRIPE_LEGACY_PAYMENTS_MODULE=1'
    );

    const moduleSource = readRepo(
      'packages/payments/ios/StripePaymentsModule.mm'
    );
    expect(moduleSource).toContain('#if !STRIPE_LEGACY_PAYMENTS_MODULE');
    expect(moduleSource).toContain(`+ (NSString *)moduleName
{
  return @"StripePayments";
}`);
    expect(moduleSource).toContain(`+ (void)load
{`);
    expect(moduleSource)
      .toContain(`if (NSClassFromString(@"StripeLegacySdkModule") != Nil) {
    return;
  }
  RCTRegisterModule(self);`);
    const legacyModule = readRepo('ios/StripeSdk.mm');
    expect(legacyModule).toContain(`@implementation StripeLegacySdkModule

+ (NSString *)moduleName
{
  return @"StripePayments";
}`);
    expect(legacyModule).toContain('StripeLegacySdkModuleClaimStripePayments');
    expect(readRepo('packages/core/ios/StripeCoreSdk.mm')).toContain(
      'RCT_EXPORT_MODULE(StripeSdk)'
    );
    expect(readRepo('example/ios/Podfile')).toContain(
      "ENV['STRIPE_LEGACY_PAYMENTS_MODULE'] = '1'"
    );
    expect(readRepo('example/ios/Podfile')).toContain(
      "pod 'stripe-react-native-payments', path: '../../packages/payments'"
    );
  });

  it('builds the Android library from the payments sources at minSdk 24', () => {
    const gradle = readRepo('packages/payments/android/build.gradle');
    expect(gradle).toContain('def libraryMinSdk = 24');
    expect(gradle).toContain('minSdkVersion configuredMinSdk');
    expect(gradle).toContain(
      'buildConfigField "boolean", "LEGACY_ROOT_ALSO_INSTALLED", legacyRootAlsoInstalled.toString()'
    );
    expect(gradle).not.toContain('jvmTarget');
    expect(gradle).not.toContain('kotlinOptions');

    const kotlinSources = [
      'packages/payments/android/src/main/java/com/reactnativestripe/payments/StripePaymentsModule.kt',
      'packages/payments/android/src/main/java/com/reactnativestripe/payments/StripePaymentsPackage.kt',
    ];
    for (const source of kotlinSources) {
      const contents = readRepo(source);
      expect(contents).not.toContain('ViewTreeLifecycleOwner');
      expect(contents).not.toContain('paymentsheet');
    }
    expect(gradle).toContain(
      "def legacyProject = rootProject.subprojects.find { it.path == ':stripe_stripe-react-native' }"
    );
    expect(gradle).toContain('legacyProject != null');
    expect(gradle).toContain(
      'rootProject.hasProperty("StripeLegacyPaymentsModule")'
    );
    expect(readRepo('example/android/settings.gradle')).toContain(
      "project(paymentsProjectPath).projectDir = new File(settingsDir, '../../packages/payments/android')"
    );
    expect(readRepo('example/package.json')).toContain(
      '"@stripe/react-native-payments": "link:../packages/payments"'
    );
    expect(readRepo('android/build.gradle')).toContain(
      `def paymentsProject = rootProject.subprojects.find { it.path == ':stripe_react-native-payments' }
  if (paymentsProject != null) {
    implementation paymentsProject
  }`
    );
  });

  it('rejects a disabled new architecture when the payments library is configured', () => {
    const result = runPaymentsGradle([
      '-PnewArchEnabled=false',
      '-PextMinSdk=24',
    ]);
    expect(result.status).not.toBe(0);
    expect(result.output).toContain(
      'stripe-react-native-payments requires the React Native new architecture. Set newArchEnabled=true in android/gradle.properties.'
    );
  }, 180000);

  it('rejects minSdk 23 when the payments library is configured', () => {
    const result = runPaymentsGradle([
      '-PnewArchEnabled=true',
      '-PextMinSdk=23',
    ]);
    expect(result.status).not.toBe(0);
    expect(result.output).toContain(
      'stripe-react-native-payments requires Android minSdk 24 or higher (configured 23). Raise minSdkVersion in your app.'
    );
  }, 180000);

  it('marks the package ready for the gate once the native module is published', () => {
    const gate = JSON.parse(readRepo('tooling/package-gate/packages.json')) as {
      packages: Record<
        string,
        { status: string; expo?: { probe?: string; plugin?: unknown } }
      >;
    };
    const payments = gate.packages['@stripe/react-native-payments'];
    expect(payments?.status).toBe('ready');
    expect(payments?.expo?.probe).toBe('probes/payments.tsx');
    expect(payments?.expo?.plugin).toEqual([
      '@stripe/react-native-payments',
      {
        merchantIdentifier: 'merchant.com.stripe.reactnative.smoke',
        enableGooglePay: true,
      },
    ]);
    expect(
      fs.existsSync(
        path.join(repoRoot, 'examples/expo-smoke/probes/payments.tsx')
      )
    ).toBe(true);
  });
});
