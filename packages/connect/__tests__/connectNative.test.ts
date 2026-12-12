import fs from 'fs';
import path from 'path';
import { NativeModules, TurboModuleRegistry } from 'react-native';

import { loadConnectAuthNative } from '../src/connectNative';

const packageRoot = path.join(__dirname, '..');

describe('loadConnectAuthNative', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    delete NativeModules.StripeConnect;
    delete NativeModules.StripeUnextracted;
  });

  it('returns null when nothing can open an authenticated web view', () => {
    jest.spyOn(TurboModuleRegistry, 'get').mockReturnValue(null);
    expect(loadConnectAuthNative()).toBeNull();
    jest.spyOn(TurboModuleRegistry, 'get').mockReturnValue(1 as never);
    NativeModules.StripeConnect = { openAuthenticatedWebView() {} };
    expect(loadConnectAuthNative()).toBeNull();
  });

  it('uses StripeConnect and does not fall back to the umbrella module', () => {
    const connect = {
      openAuthenticatedWebView: jest.fn(),
      downloadAndShareFile: jest.fn(),
    };
    const umbrella = {
      openAuthenticatedWebView: jest.fn(),
      downloadAndShareFile: jest.fn(),
    };
    jest.spyOn(TurboModuleRegistry, 'get').mockImplementation(((
      name: string
    ) => {
      if (name === 'StripeConnect') {
        return connect;
      }
      if (name === 'StripeUnextracted') {
        return umbrella;
      }
      return null;
    }) as never);
    expect(loadConnectAuthNative()).toBe(connect);
    jest.spyOn(TurboModuleRegistry, 'get').mockReturnValue(null);
    NativeModules.StripeUnextracted = umbrella;
    expect(loadConnectAuthNative()).toBeNull();
    NativeModules.StripeConnect = connect;
    expect(loadConnectAuthNative()).toBe(connect);
  });

  it('loads StripeConnect from the codegen spec', async () => {
    const openAuthenticatedWebView = jest.fn(async () => ({
      url: 'stripe-connect://done',
    }));
    const downloadAndShareFile = jest.fn(async () => ({ success: true }));
    let getEnforcing: jest.SpyInstance;
    let spec: {
      openAuthenticatedWebView: (
        authId: string,
        url: string
      ) => Promise<{ url?: string } | null>;
      downloadAndShareFile: (
        url: string,
        filename: string | null
      ) => Promise<{ success: boolean }>;
    };
    jest.isolateModules(() => {
      const registry = require('react-native')
        .TurboModuleRegistry as typeof TurboModuleRegistry;
      getEnforcing = jest.spyOn(registry, 'getEnforcing').mockImplementation(((
        name: string
      ) => {
        if (name !== 'StripeConnect') {
          throw new Error(`unexpected module ${name}`);
        }
        return { openAuthenticatedWebView, downloadAndShareFile };
      }) as typeof TurboModuleRegistry.getEnforcing);
      spec = require('../src/specs/NativeStripeConnectModule').default;
    });
    await expect(
      spec!.openAuthenticatedWebView('auth', 'https://verify.stripe.com')
    ).resolves.toEqual({ url: 'stripe-connect://done' });
    await expect(
      spec!.downloadAndShareFile('https://files.stripe.com/a.csv', null)
    ).resolves.toEqual({ success: true });
    expect(getEnforcing!).toHaveBeenCalledWith('StripeConnect');
  });

  it('implements the generated spec on iOS and Android', () => {
    const header = fs.readFileSync(
      path.join(packageRoot, 'ios/StripeConnectModule.h'),
      'utf8'
    );
    const module = fs.readFileSync(
      path.join(packageRoot, 'ios/StripeConnectModule.mm'),
      'utf8'
    );
    const android = fs.readFileSync(
      path.join(
        packageRoot,
        'android/src/main/java/com/reactnativestripe/connect/StripeConnectAuth.kt'
      ),
      'utf8'
    );
    const packageSource = fs.readFileSync(
      path.join(
        packageRoot,
        'android/src/main/java/com/reactnativestripe/connect/StripeConnectPackage.kt'
      ),
      'utf8'
    );
    expect(header).toContain('NativeStripeConnectModuleSpec');
    expect(module).toContain('RCT_EXPORT_MODULE(StripeConnect)');
    expect(module).toContain('NativeStripeConnectModuleSpecJSI');
    expect(module).toContain('openAuthenticatedWebView:');
    expect(module).toContain('downloadAndShareFile:');
    expect(module).toContain('authWebViewDeepLinkHandled:');
    expect(module).toContain('storeStripeConnectDeepLink:');
    expect(module).toContain('pollAndClearPendingStripeConnectUrls:');
    expect(android).toContain(': NativeStripeConnectModuleSpec(reactContext)');
    expect(android).not.toContain('ReactContextBaseJavaModule');
    expect(android).toContain(
      'const val NAME = NativeStripeConnectModuleSpec.NAME'
    );
    expect(packageSource).toContain(
      'reactModule?.isCxxModule ?: false,\n        true,'
    );
  });
});
