import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';

const repoRoot = path.join(__dirname, '..', '..', '..');

function readRepo(relativePath: string): string {
  return fs.readFileSync(path.join(repoRoot, relativePath), 'utf8');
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
    ios?: { componentProvider: Record<string, string> };
  };
};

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
    expect(paymentsPackage.codegenConfig.type).toBe('all');
    expect(paymentsPackage.codegenConfig.jsSrcsDir).toBe('src/specs');
    expect(paymentsPackage.codegenConfig.ios?.componentProvider).toEqual({
      ApplePayButton: 'ApplePayButtonComponentView',
      AddressSheetView: 'AddressSheetViewComponentView',
      AuBECSDebitForm: 'AuBECSDebitFormComponentView',
      CardField: 'CardFieldComponentView',
      CardForm: 'CardFormComponentView',
      EmbeddedPaymentElementView: 'EmbeddedPaymentElementViewComponentView',
      PaymentMethodMessagingElementView:
        'PaymentMethodMessagingElementViewComponentView',
      CheckoutPaymentElementView: 'CheckoutPaymentElementViewComponentView',
      CheckoutCurrencySelectorElementView:
        'CheckoutCurrencySelectorElementViewComponentView',
      CheckoutExpressCheckoutElementView:
        'CheckoutExpressCheckoutElementViewComponentView',
      StripeContainer: 'StripeContainerComponentView',
    });
    const rootComponents = JSON.parse(readRepo('package.json')).codegenConfig
      .ios.componentProvider;
    expect(rootComponents).toEqual({
      AddToWalletButton: 'AddToWalletButtonComponentView',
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

  it('loads StripePayments through TurboModuleRegistry.getEnforcing', async () => {
    const handleURLCallback = jest.fn(async () => true);
    let getEnforcing: jest.SpyInstance;
    let spec: { handleURLCallback: (url: string) => Promise<boolean> };
    jest.isolateModules(() => {
      const { TurboModuleRegistry } = require('react-native');
      getEnforcing = jest
        .spyOn(TurboModuleRegistry, 'getEnforcing')
        .mockImplementation((name) => {
          if (name !== 'StripePayments') {
            throw new Error(`unexpected module ${name}`);
          }
          return { handleURLCallback };
        });
      spec = require('../src/specs/NativeStripePaymentsModule').default;
    });
    await expect(spec!.handleURLCallback('https://example.com')).resolves.toBe(
      true
    );
    expect(getEnforcing!).toHaveBeenCalledWith('StripePayments');
    expect(handleURLCallback).toHaveBeenCalledWith('https://example.com');
  });

  it('forwards payments module access through the lazy proxy', () => {
    const handleURLCallback = jest.fn(async () => true);
    const native = Object.defineProperty({ handleURLCallback }, 'fixed', {
      value: 'locked',
      enumerable: true,
      configurable: false,
    });
    let getEnforcing: jest.SpyInstance;
    jest.isolateModules(() => {
      const { TurboModuleRegistry } = require('react-native');
      const installed = TurboModuleRegistry.getEnforcing as jest.Mock & {
        mockRestore?: () => void;
      };
      installed.mockRestore?.();
      const original =
        TurboModuleRegistry.getEnforcing.bind(TurboModuleRegistry);
      getEnforcing = jest
        .spyOn(TurboModuleRegistry, 'getEnforcing')
        .mockImplementation((name: unknown) => {
          if (name === 'StripePayments') {
            return native;
          }
          return original(name as string);
        });
      const { NativeStripePaymentsModule } =
        require('../src') as typeof import('../src');
      expect(NativeStripePaymentsModule.handleURLCallback).toBe(
        handleURLCallback
      );
      const replacement = jest.fn(async () => false);
      NativeStripePaymentsModule.handleURLCallback = replacement;
      expect(native.handleURLCallback).toBe(replacement);
      expect('fixed' in NativeStripePaymentsModule).toBe(true);
      expect(Object.keys(NativeStripePaymentsModule)).toEqual(
        expect.arrayContaining(['handleURLCallback', 'fixed'])
      );
      expect(
        Object.getOwnPropertyDescriptor(
          NativeStripePaymentsModule,
          'handleURLCallback'
        )?.configurable
      ).toBe(true);
      expect(
        Object.getOwnPropertyDescriptor(NativeStripePaymentsModule, 'missing')
      ).toBeUndefined();
      expect(
        Object.getOwnPropertyDescriptor(NativeStripePaymentsModule, 'fixed')
          ?.value
      ).toBe('locked');
    });
    getEnforcing!.mockRestore();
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
    expect(podspec).toContain(
      "products: ['StripePaymentsUI', 'StripePaymentSheet', 'StripeApplePay']"
    );
    expect(podspec).toContain(
      "s.dependency 'StripePaymentsUI', stripe_version"
    );
    expect(podspec).toContain(
      "s.dependency 'StripePaymentSheet', stripe_version"
    );
    expect(podspec).toContain("s.dependency 'StripeApplePay', stripe_version");
    expect(podspec).toContain('-Wl,-reexport_framework,StripePaymentsUI');
    expect(podspec).toContain('-Wl,-reexport_framework,StripeApplePay');
    expect(podspec).toContain('-Wl,-reexport_framework,StripePaymentSheet');
    expect(podspec).not.toContain('-Wl,-reexport_library');
    expect(podspec).toContain("s.dependency 'stripe-react-native-core'");
    expect(podspec).toContain(
      '$(SYMROOT)/$(CONFIGURATION)$(EFFECTIVE_PLATFORM_NAME)/PackageFrameworks'
    );
    expect(podspec).not.toContain('StripeFinancialConnections');
    expect(podspec).not.toContain("'StripePayments'");
    expect(podspec).not.toContain('kotlinOptions');
    const rootPodspec = readRepo('stripe-react-native.podspec');
    expect(rootPodspec).toContain(
      "core.dependency 'stripe-react-native-payments'"
    );
    expect(rootPodspec).toContain(
      "core.dependency 'StripeFinancialConnections', stripe_version"
    );
    expect(rootPodspec).toContain(
      "core.dependency 'StripeIssuing', stripe_version"
    );
    expect(rootPodspec).not.toContain("core.dependency 'StripePaymentSheet'");
    expect(rootPodspec).not.toContain("core.dependency 'StripePayments'");
    expect(rootPodspec).not.toContain(
      "core.dependency 'Stripe', stripe_version"
    );
    const spm = readRepo('packages/core/stripe_spm.rb');
    expect(spm).toContain(`CORE_PRODUCTS = %w[
    StripeFinancialConnections
    StripeIssuing
  ]`);
    expect(spm).not.toContain('UNEXTRACTED_PRODUCTS');
    expect(spm).not.toContain('def stripe_spm_activate_hooks!');
    expect(spm).not.toContain('def stripe_spm_declare!');
    expect(spm).not.toContain('*_PackageProduct) continue');
    expect(spm).not.toContain("name '*_PackageProduct.framework'");
    const corePodspec = readRepo(
      'packages/core/stripe-react-native-core.podspec'
    );
    expect(corePodspec).not.toContain('stripe_spm_activate_hooks!');
    expect(corePodspec).not.toContain('stripe_spm_declare!');
    expect(rootPodspec).toContain(
      'stripe_spm_activate!(s, version: stripe_version)'
    );
    expect(rootPodspec).not.toContain('stripe_spm_declare!');
    expect(rootPodspec).not.toContain('stripe_spm_activate_hooks!');
    expect(readRepo('package.json')).toContain(
      '"@stripe/react-native-payments": "0.0.0"'
    );
    expect(readRepo('package.json')).toContain(
      '"@stripe/react-native-core": "0.0.0"'
    );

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

  it('registers StripePayments on the payments module', () => {
    const moduleSource = readRepo(
      'packages/payments/ios/StripePaymentsModule.mm'
    );
    expect(moduleSource).not.toContain('STRIPE_LEGACY_PAYMENTS_MODULE');
    expect(moduleSource).toContain(`+ (NSString *)moduleName
{
  return @"StripePayments";
}`);
    expect(moduleSource).toContain('RCTRegisterModule(self);');
    const legacyModule = readRepo('ios/StripeSdk.mm');
    expect(legacyModule).toContain(`+ (NSString *)moduleName
{
  return @"StripeUnextracted";
}`);
    expect(legacyModule).not.toContain('RCT_EXPORT_MODULE(StripePayments)');
    const paymentMethods = [
      'confirmPayment',
      'confirmSetupIntent',
      'createPaymentMethod',
      'initPaymentSheet',
      'presentPaymentSheet',
      'createToken',
      'handleNextAction',
      'initCustomerSheet',
      'createEmbeddedPaymentElement',
      'createCheckout',
      'initLinkController',
      'confirmPlatformPay',
      'handleURLCallback',
      'retrievePaymentIntent',
      'confirmPaymentSheetPayment',
      'handleNextActionForSetup',
      'presentCustomerSheet',
      'confirmCheckout',
    ];
    for (const method of paymentMethods) {
      expect(moduleSource).toContain(`RCT_EXPORT_METHOD(${method}`);
      expect(legacyModule).not.toContain(`RCT_EXPORT_METHOD(${method}`);
    }
    for (const method of [
      'collectBankAccount',
      'canAddCardToWallet',
      'isCardInWallet',
    ]) {
      expect(legacyModule).toContain(`RCT_EXPORT_METHOD(${method}`);
      expect(moduleSource).not.toContain(`RCT_EXPORT_METHOD(${method}`);
    }
    const connectModule = readRepo(
      'packages/connect/ios/StripeConnectModule.mm'
    );
    for (const method of ['openAuthenticatedWebView', 'downloadAndShareFile']) {
      expect(connectModule).toContain(`RCT_EXPORT_METHOD(${method}`);
      expect(legacyModule).not.toContain(`RCT_EXPORT_METHOD(${method}`);
      expect(moduleSource).not.toContain(`RCT_EXPORT_METHOD(${method}`);
    }
    expect(readRepo('packages/payments/src/paymentSheet.ts')).toContain(
      "getEnforcing('StripePayments')"
    );
    expect(readRepo('packages/payments/src/paymentSheet.ts')).not.toContain(
      'StripeUnextracted'
    );
    expect(legacyModule).not.toContain(
      'StripeLegacySdkModuleClaimStripePayments'
    );
    expect(readRepo('packages/core/ios/StripeCoreSdk.mm')).toContain(
      'RCT_EXPORT_MODULE(StripeSdk)'
    );
    expect(readRepo('example/ios/Podfile')).not.toContain(
      'STRIPE_LEGACY_PAYMENTS_MODULE'
    );
    expect(readRepo('example/ios/Podfile')).not.toContain('dynamic_lookup');
    expect(readRepo('example/ios/Podfile')).toContain(
      "pod 'stripe-react-native-payments', path: '../../packages/payments'"
    );
  });

  it('builds the Android library from the payments sources at minSdk 24', () => {
    const gradle = readRepo('packages/payments/android/build.gradle');
    expect(gradle).toContain('def libraryMinSdk = 24');
    expect(gradle).toContain('minSdkVersion configuredMinSdk');
    expect(gradle).toContain(
      'api "com.stripe:stripe-android:${stripeVersion}"'
    );
    expect(gradle).not.toContain(
      'implementation "com.stripe:stripe-android:${stripeVersion}"'
    );
    expect(gradle).toContain(
      'api "com.stripe:payment-method-messaging:${stripeVersion}"'
    );
    expect(gradle).not.toContain(
      'implementation "com.stripe:payment-method-messaging:${stripeVersion}"'
    );
    expect(gradle).toContain("it.path == ':stripe_react-native-core'");
    expect(gradle).not.toContain('financial-connections');
    expect(gradle).not.toContain('LEGACY_ROOT_ALSO_INSTALLED');
    expect(gradle).not.toContain('jvmTarget');
    expect(gradle).not.toContain('kotlinOptions');

    const kotlinSources = [
      'packages/payments/android/src/main/java/com/reactnativestripesdk/StripePaymentsModule.kt',
      'packages/payments/android/src/main/java/com/reactnativestripe/payments/StripePaymentsPackage.kt',
    ];
    const moduleSourceKt = readRepo(kotlinSources[0]);
    const paymentViews = [
      'CardFieldViewManager',
      'CardFormViewManager',
      'AuBECSDebitFormViewManager',
      'AddressSheetViewManager',
      'EmbeddedPaymentElementViewManager',
      'PaymentMethodMessagingElementViewManager',
      'CheckoutPaymentElementViewManager',
      'CheckoutCurrencySelectorElementViewManager',
      'CheckoutExpressCheckoutElementViewManager',
      'StripeContainerManager',
      'GooglePayButtonManager',
    ];
    const paymentsPackageSource = readRepo(kotlinSources[1]);
    const legacyPackage = readRepo(
      'android/src/main/java/com/reactnativestripesdk/StripeSdkPackage.kt'
    );
    for (const view of paymentViews) {
      expect(paymentsPackageSource).toContain(`${view}(`);
      expect(legacyPackage).not.toContain(`${view}(`);
    }
    expect(legacyPackage).toContain('AddToWalletButtonManager()');
    expect(legacyPackage).not.toContain('NavigationBarManager');
    expect(legacyPackage).not.toContain('ConnectInlineHostManager');
    const connectPackage = readRepo(
      'packages/connect/android/src/main/java/com/reactnativestripe/connect/StripeConnectPackage.kt'
    );
    expect(connectPackage).toContain('NavigationBarManager()');
    expect(connectPackage).toContain('ConnectInlineHostManager()');
    expect(paymentsPackageSource).not.toContain('NavigationBarManager');
    for (const method of [
      'confirmPayment',
      'initPaymentSheet',
      'createPaymentMethod',
      'createCheckout',
      'initCustomerSheet',
      'createEmbeddedPaymentElement',
      'confirmPlatformPay',
      'handleURLCallback',
      'retrievePaymentIntent',
      'confirmPaymentSheetPayment',
      'handleNextActionForSetup',
      'presentCustomerSheet',
      'confirmCheckout',
    ]) {
      expect(moduleSourceKt).toContain(`fun ${method}(`);
      expect(
        readRepo(
          'android/src/main/java/com/reactnativestripesdk/StripeSdkModule.kt'
        )
      ).not.toContain(`fun ${method}(`);
    }
    const legacyModuleKt = readRepo(
      'android/src/main/java/com/reactnativestripesdk/StripeSdkModule.kt'
    );
    for (const method of [
      'collectBankAccount',
      'canAddCardToWallet',
      'isCardInWallet',
    ]) {
      expect(legacyModuleKt).toContain(`fun ${method}(`);
      expect(moduleSourceKt).not.toContain(`fun ${method}(`);
    }
    const connectAuth = readRepo(
      'packages/connect/android/src/main/java/com/reactnativestripe/connect/StripeConnectAuth.kt'
    );
    for (const method of ['openAuthenticatedWebView', 'downloadAndShareFile']) {
      expect(connectAuth).toContain(`fun ${method}(`);
      expect(legacyModuleKt).not.toContain(`fun ${method}(`);
      expect(moduleSourceKt).not.toContain(`fun ${method}(`);
    }
    expect(gradle).not.toContain('StripeLegacyPaymentsModule');
    expect(readRepo('example/android/settings.gradle')).toContain(
      "project(paymentsProjectPath).projectDir = new File(settingsDir, '../../packages/payments/android')"
    );
    expect(readRepo('example/package.json')).toContain(
      '"@stripe/react-native-payments": "link:../packages/payments"'
    );
    const rootGradle = readRepo('android/build.gradle');
    const rootCode = rootGradle
      .split('\n')
      .map((line) => line.replace(/\/\/.*$/, ''))
      .join('\n');
    expect(rootCode).toContain(
      'implementation project(":stripe_react-native-payments")'
    );
    expect(rootCode).not.toContain('if (paymentsProject != null)');
    expect(rootCode).not.toMatch(
      /\.find\b[\s\S]{0,240}:stripe_react-native-payments|:stripe_react-native-payments[\s\S]{0,240}\.find\b/
    );
  });

  it('keeps financial-connections on the root Android module without redeclaring stripe-android or payment-method-messaging', () => {
    const rootGradle = readRepo('android/build.gradle');
    const declares = (configuration: string, artifact: string) =>
      rootGradle.split('\n').some((line) => {
        const code = line.replace(/\/\/.*$/, '').trim();
        return (
          (code.startsWith(`${configuration} `) ||
            code.startsWith(`${configuration}(`)) &&
          code.includes(`com.stripe:${artifact}`)
        );
      });

    expect(declares('implementation', 'stripe-android')).toBe(false);
    expect(declares('api', 'stripe-android')).toBe(false);
    expect(declares('implementation', 'payment-method-messaging')).toBe(false);
    expect(declares('api', 'payment-method-messaging')).toBe(false);
    expect(
      rootGradle
        .split('\n')
        .some(
          (line) =>
            line.replace(/\/\/.*$/, '').trim() ===
            'implementation("com.stripe:financial-connections:$stripeVersion")'
        )
    ).toBe(true);
  });

  it('wires verifyPaymentsGuards into the Android unit lanes (wiring check; the task runs the guards)', () => {
    const gradle = readRepo('packages/payments/android/build.gradle');
    expect(gradle).toContain(
      'throw new GradleException("stripe-react-native-payments requires the React Native new architecture. Set newArchEnabled=true in android/gradle.properties.")'
    );
    expect(gradle).toContain('if (configuredMinSdk < libraryMinSdk) {');
    expect(gradle).toContain(
      'throw new GradleException("stripe-react-native-payments requires Android minSdk ${libraryMinSdk} or higher (configured ${configuredMinSdk}). Raise minSdkVersion in your app.")'
    );
    expect(gradle).toContain('tasks.register("verifyPaymentsGuards")');
    expect(gradle).toContain(
      'requireFailure(runFixture(["-PnewArchEnabled=false", "-PextMinSdk=${libraryMinSdk}"]), newArchMessage)'
    );
    expect(gradle).toContain(
      'requireFailure(runFixture(["-PnewArchEnabled=true", "-PextMinSdk=23"]), minSdkMessage)'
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
      /title: Verify Payments Android Guards[\s\S]*?cd "\$BITRISE_SOURCE_DIR\/example\/android"\n\s*\.\/gradlew :stripe_react-native-payments:verifyPaymentsGuards\n/
    );

    const unitScript = readRepo('scripts/test-unit-android.mjs');
    expect(unitScript).toContain(
      "const PAYMENTS_PROJECT = ':stripe_react-native-payments';"
    );
    expect(unitScript).toContain(
      'args.push(`${PAYMENTS_PROJECT}:verifyPaymentsGuards`);'
    );
  });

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
    const probe = readRepo('examples/expo-smoke/probes/payments.tsx');
    expect(probe).not.toContain('isAvailable');
    expect(probe).toContain("getEnforcing('StripePayments')");
  });
});
