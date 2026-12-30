import fs from 'fs';
import path from 'path';

const repoRoot = path.join(__dirname, '..', '..', '..');

function readRepo(relativePath: string): string {
  return fs.readFileSync(path.join(repoRoot, relativePath), 'utf8');
}

describe('payments TurboModule', () => {
  it('loads the root spec as StripeSdk', () => {
    let getEnforcing: jest.SpyInstance;
    let spec: typeof import('../../../src/specs/NativeStripeSdkModule').default;
    jest.isolateModules(() => {
      const { TurboModuleRegistry } = require('react-native');
      getEnforcing = jest
        .spyOn(TurboModuleRegistry, 'getEnforcing')
        .mockImplementation((name) => {
          if (name !== 'StripeSdk') {
            throw new Error(`unexpected module ${name}`);
          }
          return { confirmPayment: jest.fn() };
        });
      spec = require('../../../src/specs/NativeStripeSdkModule').default;
    });
    expect(getEnforcing!.mock.calls).toEqual([['StripeSdk']]);
    expect(spec!).toEqual(
      expect.objectContaining({ confirmPayment: expect.any(Function) })
    );
    expect(readRepo('src/specs/NativeStripeSdkModule.ts')).toContain(
      "TurboModuleRegistry.getEnforcing<Spec>('StripeSdk')"
    );
  });

  it('exports the renamed iOS class as StripeSdk and binds initialise to the root owner', () => {
    const paymentsModule = readRepo('ios/StripeSdk.mm');
    expect(paymentsModule).toContain('RCT_EXPORT_MODULE(StripeSdk)');
    expect(paymentsModule).not.toContain('RCT_EXPORT_MODULE()');
    expect(paymentsModule).toContain(
      '[StripeSdkModule bindProcessClientOwner:self]'
    );
    expect(readRepo('packages/core/ios/StripeCoreSdk.mm')).toContain(
      'RCT_EXPORT_MODULE(StripeCoreSdk)'
    );
    expect(readRepo('ios/StripeSdk.h')).toContain('StripeCoreSdk');
  });

  it('gives the payments iOS module a class name distinct from the root module', () => {
    const header = readRepo('packages/payments/ios/StripePaymentsModule.h');
    const impl = readRepo('packages/payments/ios/StripePaymentsModule.mm');
    expect(header).not.toContain('@interface StripePaymentsModule');
    expect(impl).not.toContain('@interface StripePaymentsModule');
    expect(impl).not.toContain('@implementation StripePaymentsModule');
    expect(header).toContain('StripeReactNativePaymentsModule');
    expect(impl).toContain('@implementation StripeReactNativePaymentsModule');
    expect(impl).toContain('return @"StripePayments"');
    expect(readRepo('ios/StripeSdk.h')).toContain(
      '@interface StripePaymentsModule'
    );
  });

  it('links the payments package to the core module', () => {
    expect(readRepo('android/build.gradle')).toContain(
      'implementation project(":stripe_react-native-core")'
    );
    expect(readRepo('stripe-react-native.podspec')).toContain(
      "core.dependency 'stripe-react-native-core'"
    );
  });
});
