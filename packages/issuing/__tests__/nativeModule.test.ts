import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';

const repoRoot = path.join(__dirname, '..', '..', '..');

function readRepo(relativePath: string): string {
  return fs.readFileSync(path.join(repoRoot, relativePath), 'utf8');
}

const libraryGradle = readRepo('packages/issuing/android/build.gradle');

function gradleIndex(source: string): number {
  const index = libraryGradle.indexOf(source);
  expect(index).toBeGreaterThanOrEqual(0);
  return index;
}

describe('issuing native module', () => {
  it('matches core FRAMEWORK_SEARCH_PATHS and omits Issuing module map flags', () => {
    const corePodspec = readRepo(
      'packages/core/stripe-react-native-core.podspec'
    );
    const podspec = readRepo(
      'packages/issuing/stripe-react-native-issuing.podspec'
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
    expect(podspec).not.toContain('StripeIssuing.framework/Modules');
    expect(podspec).not.toMatch(
      /'OTHER_SWIFT_FLAGS'\s*=>[^}]*StripeIssuing\.framework\/Modules/
    );
  });

  it('depends on core only and publishes PassKit and TapAndPay, not payments', () => {
    const manifest = JSON.parse(readRepo('packages/issuing/package.json')) as {
      dependencies: Record<string, string>;
      codegenConfig: {
        name: string;
        type: string;
        ios?: { componentProvider: Record<string, string> };
      };
      peerDependencies: Record<string, string>;
    };
    expect(manifest.dependencies).toEqual({
      '@stripe/react-native-core': '0.0.0',
    });
    expect(manifest.peerDependencies['react-native']).toBe('>=0.82.0');
    expect(manifest.codegenConfig.name).toBe('rnstripeissuing');
    expect(manifest.codegenConfig.type).toBe('all');
    expect(manifest.codegenConfig.ios?.componentProvider).toEqual({
      StripeIssuingAddToWalletButton:
        'StripeIssuingAddToWalletButtonComponentView',
    });
    const podspec = readRepo(
      'packages/issuing/stripe-react-native-issuing.podspec'
    );
    expect(podspec).toContain("s.platforms    = { :ios => '15.0' }");
    expect(podspec).toContain("s.frameworks = 'PassKit'");
    expect(podspec).toContain("'StripeIssuing'");
    expect(podspec).toContain("s.dependency 'stripe-react-native-core'");
    expect(libraryGradle).toContain(
      'implementation("com.stripe:stripe-android-issuing-push-provisioning:1.3.0")'
    );
    expect(libraryGradle).not.toMatch(
      /^\s*compileOnly\("com\.stripe:stripe-android-issuing-push-provisioning:1\.3\.0"\)/m
    );
    expect(libraryGradle).toContain('play-services-tapandpay');
    expect(podspec).not.toContain('StripePayments');
    expect(podspec).not.toContain('StripePaymentsUI');
    const umbrellaGradle = readRepo('android/build.gradle');
    expect(umbrellaGradle).not.toContain(
      'stripe-android-issuing-push-provisioning'
    );
    const spm = readRepo('packages/core/stripe_spm.rb');
    expect(spm).toMatch(
      /CORE_PRODUCTS = %w\[\s*StripeFinancialConnections\s*\]\.freeze/
    );
    expect(spm).not.toMatch(/CORE_PRODUCTS = %w\[[^\]]*StripeIssuing/);
    expect(spm).toContain(
      'watched = %w[StripePayments StripePaymentSheet StripePaymentsUI StripeApplePay StripeIssuing]'
    );
    expect(spm).not.toContain('if [ -L "$BINARY" ]');
    const umbrellaPodspec = readRepo('stripe-react-native.podspec');
    expect(umbrellaPodspec).not.toContain("dependency 'StripeIssuing'");
    expect(umbrellaPodspec).not.toContain('StripeIssuing.modulemap');
    const unextracted = readRepo('ios/StripeSdk.mm');
    expect(unextracted).not.toContain('canAddCardToWallet');
    expect(unextracted).not.toContain('isCardInWallet');
    expect(readRepo('src/index.tsx')).not.toContain('AddToWalletButton');
    expect(readRepo('src/functions.ts')).not.toContain('canAddCardToWallet');
    expect(readRepo('src/functions.ts')).not.toContain('isCardInWallet');
    const button = readRepo(
      'packages/issuing/android/src/main/java/com/reactnativestripe/issuing/AddToWalletButtonView.kt'
    );
    expect(button).not.toContain('catch (_: ClassCastException)');
    expect(button).toContain('providesEventDispatcher');
    expect(button).toContain(
      'UIManagerHelper.getEventDispatcherForReactTag(reactContext, id)'
    );
    expect(libraryGradle).toContain(
      'implementation project(":stripe_react-native-core")'
    );
    for (const forbidden of [
      'stripe-react-native-payments',
      'StripePaymentSheet',
      'com.stripe:stripe-android:',
      'payment-sheet',
    ]) {
      expect(podspec).not.toContain(forbidden);
      expect(libraryGradle).not.toContain(forbidden);
    }
    expect(readRepo('packages/issuing/ios/StripeIssuingModule.mm')).toContain(
      'RCT_EXPORT_MODULE(StripeIssuing)'
    );
    expect(
      readRepo('packages/issuing/ios/StripeIssuingModule.mm')
    ).not.toContain('RCTViewManager');
    expect(readRepo('packages/issuing/src/nativeButton.tsx')).not.toContain(
      'requireNativeComponent'
    );
    expect(
      readRepo(
        'packages/issuing/ios/StripeIssuingAddToWalletButtonComponentView.mm'
      )
    ).toContain('StripeIssuingAddToWalletButtonCls');
  });

  it('rejects the old architecture in the podspec', () => {
    let podspecError = '';
    try {
      execFileSync(
        'ruby',
        [
          '-e',
          "ENV['RCT_NEW_ARCH_ENABLED'] = '0'; load 'packages/issuing/stripe-react-native-issuing.podspec'",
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
      'stripe-react-native-issuing requires the React Native new architecture. Use RCT_NEW_ARCH_ENABLED=1 in your Podfile.'
    );
  });

  it('rejects a disabled new architecture and a low minSdk before the Android plugins apply', () => {
    const guard = gradleIndex(
      'if (!isNewArchitectureEnabled) {\n' +
        '  throw new GradleException("stripe-react-native-issuing requires the React Native new architecture. Set newArchEnabled=true in android/gradle.properties.")\n' +
        '}\n'
    );
    const floor = gradleIndex(
      'if (configuredMinSdk < libraryMinSdk) {\n' +
        '  throw new GradleException("stripe-react-native-issuing requires Android minSdk ${libraryMinSdk} or higher (configured ${configuredMinSdk}). Raise minSdkVersion in your app.")\n' +
        '}\n'
    );
    const applyPlugin = gradleIndex('apply plugin: "com.android.library"');
    expect(guard).toBeLessThan(applyPlugin);
    expect(floor).toBeLessThan(applyPlugin);
    expect(libraryGradle).toContain('def libraryMinSdk = 24\n');
  });

  it('marks the package ready and wires the example app', () => {
    const gate = JSON.parse(readRepo('tooling/package-gate/packages.json')) as {
      packages: Record<
        string,
        { status: string; expo?: { probe?: string; plugin?: string } }
      >;
    };
    const issuing = gate.packages['@stripe/react-native-issuing'];
    expect(issuing?.status).toBe('ready');
    expect(issuing?.expo?.probe).toBe('probes/issuing.tsx');
    expect(issuing?.expo?.plugin).toBe('@stripe/react-native-issuing');
    const settings = readRepo('example/android/settings.gradle');
    const findProject = settings.indexOf(
      'if (settings.findProject(issuingProjectPath) == null) {\n'
    );
    const projectDir = settings.indexOf(
      "\nproject(issuingProjectPath).projectDir = new File(settingsDir, '../../packages/issuing/android')\n"
    );
    expect(findProject).toBeGreaterThanOrEqual(0);
    expect(projectDir).toBeGreaterThan(settings.indexOf('\n}\n', findProject));
    expect(readRepo('example/ios/Podfile')).toContain(
      "pod 'stripe-react-native-issuing', path: '../../packages/issuing'"
    );
    expect(readRepo('example/package.json')).toContain(
      '"@stripe/react-native-issuing": "link:../packages/issuing"'
    );
  });

  it('does not skip a symlinked SPM framework in the embed script', () => {
    const spm = readRepo('packages/core/stripe_spm.rb');
    const dynamicCheck = spm.indexOf(
      'file -b "$BINARY" | grep -q "dynamically linked" || continue\n'
    );
    const rsync = spm.indexOf('rsync -a --delete');
    expect(dynamicCheck).toBeGreaterThanOrEqual(0);
    expect(rsync).toBeGreaterThan(dynamicCheck);
    expect(spm).not.toContain('if [ -L "$BINARY" ]');
  });

  it('adds the issuing iOS tests and links StripeReactNativeIssuing', () => {
    const podfile = readRepo('example/ios/Podfile');
    expect(podfile).toContain("find_subpath('StripeIssuingTests', true)");
    expect(podfile).toContain(
      "issuing_tests.path = '../../../../packages/issuing/ios/Tests'"
    );
    expect(podfile).toContain(
      'Dir.glob("#{ws_dir.parent}/packages/issuing/ios/Tests/*.{m,swift}")'
    );
    expect(podfile).toContain("ldflags << 'StripeReactNativeIssuing'");
  });
});
