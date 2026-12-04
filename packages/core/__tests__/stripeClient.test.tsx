import React from 'react';
import {
  AppRegistry,
  NativeModules,
  Platform,
  Text,
  TurboModuleRegistry,
} from 'react-native';
import {
  act,
  render,
  renderHook,
  waitFor,
} from '@testing-library/react-native';
import {
  compareClientToProcessClient,
  createStripeClient,
  StripeClientProvider,
  useLegacyClientGuard,
  useStripeClient,
} from '../src/client';
import type { StripeClient, StripeClientOptions } from '../src/client';
import {
  CanceledError,
  FailedError,
  TimeoutError,
  UnknownError,
} from '../src/errors';
import {
  configureStripe,
  createStripeClient as createStripeClientFromPackage,
  installStripeClient,
  NavigationBarStyle,
  resolveClientArgs,
} from '../src';
import packageJson from '../package.json';

const initialise = jest.fn<Promise<void>, [Record<string, unknown>]>(
  async () => undefined
);
const createRadarSessionNative = jest.fn<
  Promise<{
    id?: string;
    error?: {
      code?: string;
      message?: string;
      localizedMessage?: string;
      declineCode?: string;
      stripeErrorCode?: string;
      type?: string;
    };
  } | null>,
  [{ publishableKey: string; stripeAccountId?: string }]
>(async () => ({ id: 'rse_123' }));
const configureNative = jest.fn<Promise<void>, [Record<string, unknown>]>(
  async () => undefined
);
const onrampInitialise = jest.fn<Promise<void>, [Record<string, unknown>]>(
  async () => undefined
);

const getConstantsNative = jest.fn(() => ({
  API_VERSIONS: { CORE: '2020-03-02', ISSUING: '2020-03-02' },
  SYSTEM_INFO: {
    sdkVersion: '26.16.1',
    osVersion: '18.0',
    deviceType: 'iPhone',
    appName: 'bridge',
    appVersion: '1.0',
    isNewArchitecture: true,
    reactNativeVersion: '0.82.0',
  },
}));
const handleURLCallbackNative = jest.fn(async () => true);

function stripeNative() {
  return {
    initialise,
    configure: configureNative,
    createRadarSession: createRadarSessionNative,
    getConstants: getConstantsNative,
    handleURLCallback: handleURLCallbackNative,
  };
}

beforeEach(() => {
  initialise.mockClear();
  configureNative.mockClear();
  createRadarSessionNative.mockReset();
  createRadarSessionNative.mockResolvedValue({ id: 'rse_123' });
  onrampInitialise.mockClear();
  jest.spyOn(AppRegistry, 'registerHeadlessTask').mockImplementation(() => {});
  Platform.OS = 'ios';
  jest.spyOn(TurboModuleRegistry, 'getEnforcing').mockImplementation(((
    name: string
  ) => {
    if (name !== 'StripeSdk') {
      throw new Error(`unexpected module ${name}`);
    }
    return stripeNative();
  }) as typeof TurboModuleRegistry.getEnforcing);
  jest.spyOn(TurboModuleRegistry, 'get').mockReturnValue(null);
  delete NativeModules.NativeUnimoduleProxy;
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('repository attribution', () => {
  it('reads a string repository through the client', () => {
    const client = createStripeClient({
      publishableKey: 'pk_test_string_repo',
    });
    expect(client.appInfo).toEqual({
      name: packageJson.name,
      version: packageJson.version,
      url: packageJson.repository,
    });
  });

  it('reads an object repository url through the client', () => {
    jest.isolateModules(() => {
      jest.doMock('../package.json', () => ({
        name: '@stripe/react-native-core',
        version: '1.2.3',
        repository: { url: 'https://github.com/stripe/stripe-react-native' },
      }));
      const { createStripeClient: create } =
        require('../src/client') as typeof import('../src/client');
      NativeModules.NativeUnimoduleProxy = {};
      const client = create({ publishableKey: 'pk_test_object_repo' });
      expect(client.appInfo).toEqual({
        name: '@stripe/react-native-core/expo',
        version: '1.2.3',
        url: 'https://github.com/stripe/stripe-react-native',
        partnerId: 'pp_partner_JBN7LkABco2yUu',
      });
    });
  });
});

describe('createStripeClient', () => {
  it('freezes the client and keeps every configured value', () => {
    const client = createStripeClient({
      publishableKey: 'pk_test_client',
      stripeAccountId: 'acct_123',
      iosMerchantIdentifier: 'merchant.com.example',
      iosUrlScheme: 'myapp',
    });

    expect(Object.isFrozen(client)).toBe(true);
    expect(client).toEqual(
      expect.objectContaining({
        publishableKey: 'pk_test_client',
        stripeAccountId: 'acct_123',
        iosMerchantIdentifier: 'merchant.com.example',
        iosUrlScheme: 'myapp',
      })
    );
    expect(client.publishableKey).toBe('pk_test_client');
    try {
      (client as { publishableKey: string }).publishableKey = 'pk_other';
    } catch (error) {
      expect(error).toBeInstanceOf(TypeError);
    }
    expect(client.publishableKey).toBe('pk_test_client');
  });

  it('keeps the 3DS navigation bar style values', () => {
    expect(NavigationBarStyle.default).toBe(0);
    expect(NavigationBarStyle.black).toBe(1);
    expect(NavigationBarStyle.blackTranslucent).toBe(2);
    expect(NavigationBarStyle[0]).toBe('default');
  });

  it('is the client exported from the package entry', () => {
    const fromEntry = createStripeClientFromPackage({
      publishableKey: 'pk_test_entry',
    });
    expect(fromEntry.publishableKey).toBe('pk_test_entry');
    expect(fromEntry.appInfo.name).toBe(packageJson.name);
    expect(fromEntry.appInfo.version).toBe(packageJson.version);
  });

  it('leaves optional fields unset and attributes the running package', () => {
    const client = createStripeClient({ publishableKey: 'pk_test_min' });
    expect(client.stripeAccountId).toBeUndefined();
    expect(client.iosMerchantIdentifier).toBeUndefined();
    expect(client.iosUrlScheme).toBeUndefined();
    expect(client.appInfo).toEqual({
      name: packageJson.name,
      version: packageJson.version,
      url: packageJson.repository,
    });
  });

  it('marks appInfo as Expo when the Expo native module is installed', () => {
    NativeModules.NativeUnimoduleProxy = {};
    const client = createStripeClient({ publishableKey: 'pk_test_expo' });
    expect(client.appInfo.name).toBe(`${packageJson.name}/expo`);
    expect(client.appInfo.partnerId).toBe('pp_partner_JBN7LkABco2yUu');
  });

  it('sends the client to native and returns the Radar session id without installing it', async () => {
    const client = createStripeClient({
      publishableKey: 'pk_test_radar',
      stripeAccountId: 'acct_radar',
      iosMerchantIdentifier: 'merchant.com.example',
      iosUrlScheme: 'myapp',
    });

    await expect(client.createRadarSession()).resolves.toBe('rse_123');
    expect(createRadarSessionNative).toHaveBeenCalledTimes(1);
    expect(createRadarSessionNative).toHaveBeenCalledWith({
      publishableKey: 'pk_test_radar',
      stripeAccountId: 'acct_radar',
      merchantIdentifier: 'merchant.com.example',
      urlScheme: 'myapp',
    });
    expect(initialise).not.toHaveBeenCalled();
    expect(TurboModuleRegistry.get).not.toHaveBeenCalled();
    expect(AppRegistry.registerHeadlessTask).not.toHaveBeenCalled();
  });

  it('sends every client field to native initialise', async () => {
    const client = createStripeClient({
      publishableKey: 'pk_test_radar',
      stripeAccountId: 'acct_radar',
      iosMerchantIdentifier: 'merchant.com.example',
      iosUrlScheme: 'myapp',
    });

    await installStripeClient(client);
    expect(initialise).toHaveBeenCalledTimes(1);
    expect(initialise).toHaveBeenCalledWith({
      publishableKey: 'pk_test_radar',
      stripeAccountId: 'acct_radar',
      urlScheme: 'myapp',
      merchantIdentifier: 'merchant.com.example',
      appInfo: client.appInfo,
    });
    expect(initialise.mock.calls[0][0]).not.toHaveProperty(
      'setReturnUrlSchemeOnAndroid'
    );
    expect(createRadarSessionNative).not.toHaveBeenCalled();
    expect(TurboModuleRegistry.get).not.toHaveBeenCalled();
    expect(AppRegistry.registerHeadlessTask).not.toHaveBeenCalled();
  });

  it('keeps root configuration passed as client options out of the client and initialise', async () => {
    const client = createStripeClient({
      publishableKey: 'pk_test_sparse',
      threeDSecure: { timeout: 4 },
      advancedFraudSignalsEnabled: false,
    } as StripeClientOptions);
    expect(client).not.toHaveProperty('threeDSecure');
    expect(client).not.toHaveProperty('advancedFraudSignalsEnabled');
    await installStripeClient(client);
    expect(initialise).toHaveBeenCalledWith({
      publishableKey: 'pk_test_sparse',
      appInfo: client.appInfo,
    });
    expect(configureNative).not.toHaveBeenCalled();
  });

  it.each([
    ['Canceled', CanceledError],
    ['Failed', FailedError],
    ['Timeout', TimeoutError],
    ['Unknown', UnknownError],
  ] as const)(
    'maps a native %s Radar failure to that error',
    async (code, ErrorClass) => {
      createRadarSessionNative.mockResolvedValue({
        error: {
          code,
          message: `${code} from native`,
          localizedMessage: `${code} local`,
          declineCode: 'do_not_honor',
          stripeErrorCode: 'card_declined',
          type: 'card_error',
        },
      });
      const client = createStripeClient({ publishableKey: `pk_radar_${code}` });
      const error = await client.createRadarSession().then(
        () => {
          throw new Error('expected a Radar failure');
        },
        (caught: unknown) => caught
      );
      expect(error).toBeInstanceOf(ErrorClass);
      expect(error).toMatchObject({
        code,
        message: `${code} from native`,
        localizedMessage: `${code} local`,
        declineCode: 'do_not_honor',
        stripeErrorCode: 'card_declined',
        type: 'card_error',
      });
      expect(initialise).not.toHaveBeenCalled();
    }
  );

  it('maps a rejected Radar call to FailedError', async () => {
    createRadarSessionNative.mockRejectedValueOnce(new Error('radar down'));
    const client = createStripeClient({ publishableKey: 'pk_radar_reject' });
    const error = await client.createRadarSession().then(
      () => {
        throw new Error('expected a Radar rejection');
      },
      (caught: unknown) => caught
    );
    expect(error).toBeInstanceOf(FailedError);
    expect(error).toMatchObject({
      code: 'Failed',
      message: 'radar down',
    });
  });

  it('rejects when Radar returns no session id', async () => {
    const client = createStripeClient({ publishableKey: 'pk_test_missing' });
    const missingId = async () => {
      try {
        await client.createRadarSession();
      } catch (error) {
        return error;
      }
      throw new Error('expected a missing Radar session id');
    };
    createRadarSessionNative.mockResolvedValueOnce(null);
    await expect(missingId()).resolves.toMatchObject({
      name: 'FailedError',
      code: 'Failed',
      message: 'Missing Radar session id',
    });
    createRadarSessionNative.mockResolvedValueOnce({});
    await expect(missingId()).resolves.toMatchObject({
      name: 'FailedError',
      code: 'Failed',
      message: 'Missing Radar session id',
    });
    createRadarSessionNative.mockResolvedValueOnce({ id: '' });
    const emptyId = await missingId();
    expect(emptyId).toMatchObject({
      code: 'Failed',
      message: 'Missing Radar session id',
    });
  });

  it('throws the web unsupported error instead of calling native', async () => {
    Platform.OS = 'web';
    const client = createStripeClient({ publishableKey: 'pk_test_web' });
    await expect(installStripeClient(client)).rejects.toMatchObject({
      code: 'WebUnsupported',
      name: 'StripeWebUnsupportedError',
    });
    await expect(client.createRadarSession()).rejects.toMatchObject({
      code: 'WebUnsupported',
      name: 'StripeWebUnsupportedError',
    });
    await expect(client.createRadarSession()).rejects.toThrow(
      /createRadarSession is not supported on web/
    );
    expect(TurboModuleRegistry.getEnforcing).not.toHaveBeenCalled();
    expect(initialise).not.toHaveBeenCalled();
    expect(createRadarSessionNative).not.toHaveBeenCalled();
  });

  it('never installs a client that is not installed or not the process client', async () => {
    await jest.isolateModulesAsync(async () => {
      const { TurboModuleRegistry: isolatedRegistry } =
        require('react-native') as typeof import('react-native');
      jest
        .spyOn(isolatedRegistry, 'getEnforcing')
        .mockImplementation((() =>
          stripeNative()) as typeof TurboModuleRegistry.getEnforcing);
      const isolated = require('../src') as typeof import('../src');
      const notInstalled = isolated.createStripeClient({
        publishableKey: 'pk_test_not_installed',
      });
      const processClient = isolated.createStripeClient({
        publishableKey: 'pk_test_process',
      });
      const other = isolated.createStripeClient({
        publishableKey: 'pk_test_other',
        stripeAccountId: 'acct_other',
      });

      for (let call = 0; call < 3; call += 1) {
        await notInstalled.createRadarSession();
      }
      expect(initialise).not.toHaveBeenCalled();

      await isolated.installStripeClient(processClient);
      for (let call = 0; call < 3; call += 1) {
        await other.createRadarSession();
      }
      expect(initialise).toHaveBeenCalledTimes(1);
      expect(initialise).toHaveBeenCalledWith(
        expect.objectContaining({ publishableKey: 'pk_test_process' })
      );
      expect(createRadarSessionNative.mock.calls).toEqual([
        ...Array(3).fill([isolated.resolveClientArgs(notInstalled)]),
        ...Array(3).fill([isolated.resolveClientArgs(other)]),
      ]);
      expect(createRadarSessionNative).toHaveBeenLastCalledWith({
        publishableKey: 'pk_test_other',
        stripeAccountId: 'acct_other',
      });
    });
  });

  it('registers the Android headless task once and forwards the client to Onramp', async () => {
    Platform.OS = 'android';
    (TurboModuleRegistry.get as jest.Mock).mockReturnValue({
      initialise: onrampInitialise,
    });
    const client = createStripeClient({
      publishableKey: 'pk_test_android',
      iosMerchantIdentifier: 'merchant.com.example',
      iosUrlScheme: 'myapp',
    });

    await installStripeClient(client);
    await installStripeClient(client);

    expect(AppRegistry.registerHeadlessTask).toHaveBeenCalledTimes(1);
    expect(AppRegistry.registerHeadlessTask).toHaveBeenCalledWith(
      'StripeKeepJsAwakeTask',
      expect.any(Function)
    );
    const factory = (AppRegistry.registerHeadlessTask as jest.Mock).mock
      .calls[0][1] as () => () => Promise<void>;
    expect(factory()()).toBeInstanceOf(Promise);
    expect(initialise).toHaveBeenCalledTimes(1);
    expect(onrampInitialise).toHaveBeenCalledTimes(1);
    expect(onrampInitialise).toHaveBeenCalledWith({
      publishableKey: 'pk_test_android',
      urlScheme: 'myapp',
      appInfo: client.appInfo,
    });
    expect(initialise.mock.calls[0][0]).not.toHaveProperty(
      'merchantIdentifier'
    );
  });

  it('shares one in-flight initialise across concurrent installStripeClient calls', async () => {
    let release: () => void = () => undefined;
    initialise.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          release = () => resolve();
        })
    );
    const client = createStripeClient({ publishableKey: 'pk_concurrent_install' });
    const first = installStripeClient(client);
    const second = installStripeClient(client);
    release();
    await Promise.all([first, second]);
    expect(initialise).toHaveBeenCalledTimes(1);
  });

  it('installs once when installStripeClient and createRadarSession share a client', async () => {
    const client = createStripeClient({
      publishableKey: 'pk_test_install',
      iosMerchantIdentifier: 'merchant.com.example',
      iosUrlScheme: 'myapp',
    });
    await installStripeClient(client);
    await expect(client.createRadarSession()).resolves.toBe('rse_123');
    expect(createRadarSessionNative).toHaveBeenCalledWith({
      publishableKey: 'pk_test_install',
      merchantIdentifier: 'merchant.com.example',
      urlScheme: 'myapp',
    });
    expect(initialise).toHaveBeenCalledTimes(1);
    expect(initialise).toHaveBeenCalledWith({
      publishableKey: 'pk_test_install',
      urlScheme: 'myapp',
      merchantIdentifier: 'merchant.com.example',
      appInfo: client.appInfo,
    });
  });

  it('reinstalls when a different client is used, including a return to the first', async () => {
    const first = createStripeClient({ publishableKey: 'pk_alt_a' });
    const second = createStripeClient({ publishableKey: 'pk_alt_b' });
    await installStripeClient(first);
    await installStripeClient(second);
    await installStripeClient(first);
    expect(initialise).toHaveBeenCalledTimes(3);
    expect(
      initialise.mock.calls.map((call) => call[0]?.publishableKey)
    ).toEqual(['pk_alt_a', 'pk_alt_b', 'pk_alt_a']);
  });

  it('initialises once for two clients created with identical options', async () => {
    Platform.OS = 'android';
    (TurboModuleRegistry.get as jest.Mock).mockReturnValue({
      initialise: onrampInitialise,
    });
    const options = {
      publishableKey: 'pk_same_options',
      stripeAccountId: 'acct_same',
      iosUrlScheme: 'myapp',
    };
    const first = createStripeClient(options);
    const second = createStripeClient({ ...options });
    expect(second).not.toBe(first);

    await installStripeClient(first);
    await installStripeClient(second);
    await first.createRadarSession();

    expect(initialise).toHaveBeenCalledTimes(1);
    expect(onrampInitialise).toHaveBeenCalledTimes(1);
    expect(initialise).toHaveBeenCalledWith({
      publishableKey: 'pk_same_options',
      stripeAccountId: 'acct_same',
      urlScheme: 'myapp',
      appInfo: first.appInfo,
    });
  });

  it('reinstalls StripeSdk and Onramp when any configuration field changes', async () => {
    Platform.OS = 'android';
    (TurboModuleRegistry.get as jest.Mock).mockReturnValue({
      initialise: onrampInitialise,
    });
    const base = { publishableKey: 'pk_config_change' };
    const clients = [
      createStripeClient(base),
      createStripeClient({ ...base, stripeAccountId: 'acct_changed' }),
      createStripeClient({ ...base, iosUrlScheme: 'otherapp' }),
      createStripeClient({ ...base, iosUrlScheme: 'thirdapp' }),
    ];
    for (const client of clients) {
      await installStripeClient(client);
    }

    const expected = [
      { publishableKey: 'pk_config_change' },
      { publishableKey: 'pk_config_change', stripeAccountId: 'acct_changed' },
      { publishableKey: 'pk_config_change', urlScheme: 'otherapp' },
      { publishableKey: 'pk_config_change', urlScheme: 'thirdapp' },
    ].map((params) => ({ ...params, appInfo: clients[0]!.appInfo }));
    expect(initialise.mock.calls.map((call) => call[0])).toEqual(expected);
    expect(onrampInitialise.mock.calls.map((call) => call[0])).toEqual(
      expected
    );
  });

  it('reinstalls the previous configuration after a partial native failure', async () => {
    Platform.OS = 'android';
    (TurboModuleRegistry.get as jest.Mock).mockReturnValue({
      initialise: onrampInitialise,
    });
    const first = createStripeClient({ publishableKey: 'pk_partial_a' });
    const second = createStripeClient({ publishableKey: 'pk_partial_b' });
    const firstAgain = createStripeClient({ publishableKey: 'pk_partial_a' });

    await installStripeClient(first);
    onrampInitialise.mockRejectedValueOnce(new Error('onramp down'));
    const onrampFailure = await installStripeClient(second).then(
      () => {
        throw new Error('expected an Onramp failure');
      },
      (caught: unknown) => caught
    );
    expect(onrampFailure).toBeInstanceOf(FailedError);
    expect(onrampFailure).toMatchObject({
      code: 'Failed',
      message: 'onramp down',
    });
    await installStripeClient(firstAgain);

    expect(
      initialise.mock.calls.map((call) => call[0]?.publishableKey)
    ).toEqual(['pk_partial_a', 'pk_partial_b', 'pk_partial_a']);
  });

  it('records the core client when Android Onramp initialise rejects, and retries only Onramp', async () => {
    Platform.OS = 'android';
    (TurboModuleRegistry.get as jest.Mock).mockReturnValue({
      initialise: onrampInitialise,
    });
    const first = createStripeClient({ publishableKey: 'pk_onramp_retry_a' });
    const second = createStripeClient({ publishableKey: 'pk_onramp_retry_b' });

    await installStripeClient(first);
    onrampInitialise.mockRejectedValueOnce(new Error('onramp down'));
    await expect(installStripeClient(second)).rejects.toBeInstanceOf(
      FailedError
    );
    expect(compareClientToProcessClient(second)).toBe('match');

    await installStripeClient(second);
    expect(initialise).toHaveBeenCalledTimes(2);
    expect(
      initialise.mock.calls.map((call) => call[0]?.publishableKey)
    ).toEqual(['pk_onramp_retry_a', 'pk_onramp_retry_b']);
    expect(onrampInitialise).toHaveBeenCalledTimes(3);
    expect(onrampInitialise).toHaveBeenLastCalledWith(
      expect.objectContaining({ publishableKey: 'pk_onramp_retry_b' })
    );
  });

  it('retries native initialise after a failure and skips it after success', async () => {
    initialise.mockRejectedValueOnce(new Error('native down'));
    const client = createStripeClient({ publishableKey: 'pk_retry' });
    const nativeFailure = await installStripeClient(client).then(
      () => {
        throw new Error('expected a native initialise failure');
      },
      (caught: unknown) => caught
    );
    expect(nativeFailure).toBeInstanceOf(FailedError);
    expect(nativeFailure).toMatchObject({
      code: 'Failed',
      message: 'native down',
    });
    await installStripeClient(client);
    await installStripeClient(client);
    expect(initialise).toHaveBeenCalledTimes(2);
    expect(initialise.mock.calls[0]?.[0]).toEqual(
      expect.objectContaining({ publishableKey: 'pk_retry' })
    );
    expect(initialise.mock.calls[1]?.[0]).toEqual(
      expect.objectContaining({ publishableKey: 'pk_retry' })
    );
  });

  it('skips Onramp initialise when the native module is absent', async () => {
    Platform.OS = 'android';
    const client = createStripeClient({ publishableKey: 'pk_test_no_onramp' });
    await installStripeClient(client);
    expect(TurboModuleRegistry.get).toHaveBeenCalledWith('OnrampSdk');
    expect(onrampInitialise).not.toHaveBeenCalled();
    expect(initialise).toHaveBeenCalledTimes(1);
  });
});

describe('install queue', () => {
  it('serializes concurrent installs of different clients so native and JS agree', async () => {
    let resolveA!: () => void;
    const deferredA = new Promise<void>((resolve) => {
      resolveA = resolve;
    });
    initialise.mockImplementationOnce(() => deferredA);

    const clientA = createStripeClient({ publishableKey: 'pk_A' });
    const clientB = createStripeClient({ publishableKey: 'pk_B' });
    const installA = installStripeClient(clientA);
    const installB = installStripeClient(clientB);

    await waitFor(() => expect(initialise).toHaveBeenCalledTimes(1));
    expect(initialise.mock.calls[0]?.[0]?.publishableKey).toBe('pk_A');
    expect(initialise).toHaveBeenCalledTimes(1);

    resolveA();
    await Promise.all([installA, installB]);
    expect(
      initialise.mock.calls.map((call) => call[0]?.publishableKey)
    ).toEqual(['pk_A', 'pk_B']);

    await installStripeClient(clientA);
    expect(
      initialise.mock.calls.map((call) => call[0]?.publishableKey)
    ).toEqual(['pk_A', 'pk_B', 'pk_A']);
  });

  it('initialises once for concurrent installs of the same client', async () => {
    let resolveFirst!: () => void;
    const deferred = new Promise<void>((resolve) => {
      resolveFirst = resolve;
    });
    initialise.mockImplementationOnce(() => deferred);

    const client = createStripeClient({ publishableKey: 'pk_same_concurrent' });
    const first = installStripeClient(client);
    const second = installStripeClient(client);
    await waitFor(() => expect(initialise).toHaveBeenCalledTimes(1));
    resolveFirst();
    await Promise.all([first, second]);
    expect(initialise).toHaveBeenCalledTimes(1);
  });

  it('keeps installing after a failed install in the queue', async () => {
    initialise.mockRejectedValueOnce(new Error('first failed'));
    const first = createStripeClient({ publishableKey: 'pk_queue_fail' });
    const second = createStripeClient({ publishableKey: 'pk_queue_ok' });

    const firstFailure = await installStripeClient(first).then(
      () => {
        throw new Error('expected first install to fail');
      },
      (caught: unknown) => caught
    );
    expect(firstFailure).toBeInstanceOf(FailedError);

    await expect(installStripeClient(second)).resolves.toBeUndefined();
    expect(
      initialise.mock.calls.map((call) => call[0]?.publishableKey)
    ).toEqual(['pk_queue_fail', 'pk_queue_ok']);
  });

  it('runs configureStripe and installStripeClient in call order', async () => {
    const client = createStripeClient({ publishableKey: 'pk_queue_order' });
    const configureX = configureStripe({ threeDSecure: { timeout: 1 } });
    const install = installStripeClient(client);
    const configureY = configureStripe({
      advancedFraudSignalsEnabled: false,
    });
    await Promise.all([configureX, install, configureY]);
    expect(configureNative.mock.invocationCallOrder[0]).toBeLessThan(
      initialise.mock.invocationCallOrder[0]!
    );
    expect(initialise.mock.invocationCallOrder[0]).toBeLessThan(
      configureNative.mock.invocationCallOrder[1]!
    );
  });
});

describe('configureStripe', () => {
  it('sends only the given root configuration to native configure', async () => {
    await configureStripe({
      threeDSecure: { timeout: 4, accentColor: '#123456' },
      advancedFraudSignalsEnabled: false,
    });
    await configureStripe({ advancedFraudSignalsEnabled: true });
    await configureStripe({});
    expect(configureNative.mock.calls).toEqual([
      [
        {
          threeDSecureParams: { timeout: 4, accentColor: '#123456' },
          advancedFraudSignalsEnabled: false,
        },
      ],
      [{ advancedFraudSignalsEnabled: true }],
      [{}],
    ]);
    expect(initialise).not.toHaveBeenCalled();
  });

  it('throws the web unsupported error instead of calling native', async () => {
    Platform.OS = 'web';
    await expect(
      configureStripe({ advancedFraudSignalsEnabled: true })
    ).rejects.toMatchObject({
      code: 'WebUnsupported',
      name: 'StripeWebUnsupportedError',
      message: expect.stringMatching(/configureStripe is not supported on web/),
    });
    expect(TurboModuleRegistry.getEnforcing).not.toHaveBeenCalled();
    expect(configureNative).not.toHaveBeenCalled();
  });

  it('maps a native rejection to a Stripe error', async () => {
    configureNative.mockRejectedValueOnce(new Error('configure down'));
    const error = await configureStripe({ threeDSecure: { timeout: 5 } }).then(
      () => {
        throw new Error('expected a configure failure');
      },
      (caught: unknown) => caught
    );
    expect(error).toBeInstanceOf(FailedError);
    expect(error).toMatchObject({ code: 'Failed', message: 'configure down' });
  });
});

describe('resolveClientArgs', () => {
  it('returns only the publishable key when the client has no account', () => {
    const client = createStripeClient({ publishableKey: 'pk_test_args' });
    expect(resolveClientArgs(client)).toStrictEqual({
      publishableKey: 'pk_test_args',
    });
  });

  it('returns the key and the connected account', () => {
    Platform.OS = 'android';
    const client = createStripeClient({
      publishableKey: 'pk_test_args_acct',
      stripeAccountId: 'acct_args',
      iosUrlScheme: 'myapp',
    });
    expect(resolveClientArgs(client)).toStrictEqual({
      publishableKey: 'pk_test_args_acct',
      stripeAccountId: 'acct_args',
    });
  });

  it('returns the iOS return scheme and merchant id on iOS', () => {
    Platform.OS = 'ios';
    const client = createStripeClient({
      publishableKey: 'pk_test_args_ios',
      stripeAccountId: 'acct_ios',
      iosUrlScheme: 'myapp',
      iosMerchantIdentifier: 'merchant.com.example',
    });
    expect(resolveClientArgs(client)).toStrictEqual({
      publishableKey: 'pk_test_args_ios',
      stripeAccountId: 'acct_ios',
      urlScheme: 'myapp',
      merchantIdentifier: 'merchant.com.example',
    });
  });

  it('omits iOS-only fields on Android', () => {
    Platform.OS = 'android';
    const client = createStripeClient({
      publishableKey: 'pk_test_args_android',
      iosUrlScheme: 'myapp',
      iosMerchantIdentifier: 'merchant.com.example',
    });
    expect(resolveClientArgs(client)).toStrictEqual({
      publishableKey: 'pk_test_args_android',
    });
  });

  it('omits an empty connected account', () => {
    const client = createStripeClient({
      publishableKey: 'pk_test_args_empty',
      stripeAccountId: '',
    });
    expect(resolveClientArgs(client)).toStrictEqual({
      publishableKey: 'pk_test_args_empty',
    });
  });

  it('returns a new object on every call without touching native', () => {
    const client = createStripeClient({
      publishableKey: 'pk_test_args_pure',
      stripeAccountId: 'acct_pure',
    });
    const first = resolveClientArgs(client);
    const second = resolveClientArgs(client);
    expect(first).not.toBe(second);
    first.publishableKey = 'pk_mutated';
    expect(resolveClientArgs(client).publishableKey).toBe('pk_test_args_pure');
    expect(TurboModuleRegistry.getEnforcing).not.toHaveBeenCalled();
    expect(initialise).not.toHaveBeenCalled();
  });

  it('works on web', () => {
    Platform.OS = 'web';
    const client = createStripeClient({ publishableKey: 'pk_test_args_web' });
    expect(resolveClientArgs(client)).toStrictEqual({
      publishableKey: 'pk_test_args_web',
    });
  });
});

describe('StripeClientProvider', () => {
  it('renders children after the first install and does not hide them when the client changes', async () => {
    let resolveInstall: (() => void) | undefined;
    initialise.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveInstall = resolve;
        })
    );
    const first = createStripeClient({ publishableKey: 'pk_first' });
    const view = render(
      <StripeClientProvider client={first}>
        <Text>child</Text>
      </StripeClientProvider>
    );

    expect(view.queryByText('child')).toBeNull();
    await waitFor(() => expect(initialise).toHaveBeenCalledTimes(1));
    expect(initialise).toHaveBeenCalledWith({
      publishableKey: 'pk_first',
      appInfo: first.appInfo,
    });
    expect(createRadarSessionNative).not.toHaveBeenCalled();
    expect(configureNative).not.toHaveBeenCalled();

    resolveInstall?.();
    await waitFor(() => expect(view.getByText('child')).toBeTruthy());

    const second = createStripeClient({ publishableKey: 'pk_second' });
    view.rerender(
      <StripeClientProvider client={second}>
        <Text>child</Text>
      </StripeClientProvider>
    );
    expect(view.getByText('child')).toBeTruthy();
    await waitFor(() => expect(initialise).toHaveBeenCalledTimes(2));
    expect(initialise.mock.calls[1]?.[0]).toEqual(
      expect.objectContaining({ publishableKey: 'pk_second' })
    );
    expect(view.getByText('child')).toBeTruthy();
  });

  it('renders children after a failed first install and logs the error', async () => {
    initialise.mockRejectedValueOnce(new Error('native down'));
    const consoleError = jest
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    const client = createStripeClient({ publishableKey: 'pk_fail' });
    const view = render(
      <StripeClientProvider client={client}>
        <Text>still here</Text>
      </StripeClientProvider>
    );
    expect(view.queryByText('still here')).toBeNull();
    await waitFor(() => expect(initialise).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(view.getByText('still here')).toBeTruthy());
    expect(consoleError).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'FailedError',
        code: 'Failed',
        message: 'native down',
      })
    );
  });

  it('does not flip ready after unmount while the first install is still pending', async () => {
    let resolveInstall: (() => void) | undefined;
    initialise.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveInstall = resolve;
        })
    );
    const client = createStripeClient({ publishableKey: 'pk_unmount_pending' });
    const view = render(
      <StripeClientProvider client={client}>
        <Text>pending child</Text>
      </StripeClientProvider>
    );
    expect(view.queryByText('pending child')).toBeNull();
    await waitFor(() => expect(initialise).toHaveBeenCalledTimes(1));
    view.unmount();
    resolveInstall?.();
    await act(async () => {
      await Promise.resolve();
    });
    // Ready must stay false for the unmounted tree; querying it throws after unmount.
    expect(initialise).toHaveBeenCalledTimes(1);
  });

  it('a nested provider renders children immediately', async () => {
    const outer = createStripeClient({ publishableKey: 'pk_ready_outer' });
    const inner = createStripeClient({ publishableKey: 'pk_ready_inner' });
    const view = render(
      <StripeClientProvider client={outer}>
        <Text>outer ready</Text>
      </StripeClientProvider>
    );
    await waitFor(() => expect(view.getByText('outer ready')).toBeTruthy());
    expect(initialise).toHaveBeenCalledTimes(1);

    view.rerender(
      <StripeClientProvider client={outer}>
        <StripeClientProvider client={inner}>
          <Text>nested child</Text>
        </StripeClientProvider>
      </StripeClientProvider>
    );
    expect(view.getByText('nested child')).toBeTruthy();
    expect(initialise).toHaveBeenCalledTimes(1);
  });

  it('renders children immediately on web', () => {
    Platform.OS = 'web';
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const client = createStripeClient({ publishableKey: 'pk_web_provider' });
    const view = render(
      <StripeClientProvider client={client}>
        <Text>web child</Text>
      </StripeClientProvider>
    );
    expect(view.getByText('web child')).toBeTruthy();
    expect(initialise).not.toHaveBeenCalled();
  });

  it('logs when restoring or updating a root install fails', async () => {
    const consoleError = jest
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    const first = createStripeClient({ publishableKey: 'pk_restore_a' });
    const second = createStripeClient({ publishableKey: 'pk_restore_b' });
    const viewA = render(
      <StripeClientProvider client={first}>
        <Text>root a</Text>
      </StripeClientProvider>
    );
    await waitFor(() => expect(viewA.getByText('root a')).toBeTruthy());
    const viewB = render(
      <StripeClientProvider client={second}>
        <Text>root b</Text>
      </StripeClientProvider>
    );
    await waitFor(() => expect(viewB.getByText('root b')).toBeTruthy());

    initialise.mockRejectedValueOnce(new Error('update failed'));
    viewB.rerender(
      <StripeClientProvider
        client={createStripeClient({ publishableKey: 'pk_restore_c' })}
      >
        <Text>root b</Text>
      </StripeClientProvider>
    );
    await waitFor(() =>
      expect(consoleError).toHaveBeenCalledWith(
        expect.objectContaining({ message: 'update failed' })
      )
    );

    initialise.mockRejectedValueOnce(new Error('unmount restore failed'));
    viewB.unmount();
    await waitFor(() =>
      expect(consoleError).toHaveBeenCalledWith(
        expect.objectContaining({ message: 'unmount restore failed' })
      )
    );
    viewA.unmount();
  });
});

describe('StripeClientProvider root configuration', () => {
  const nestedMessage =
    'StripeClientProvider ignores threeDSecure and advancedFraudSignalsEnabled on a nested provider; only the root StripeClientProvider applies them.';

  it('configures native before installing the root client', async () => {
    const client = createStripeClient({ publishableKey: 'pk_root_config' });
    render(
      <StripeClientProvider
        client={client}
        threeDSecure={{ timeout: 6 }}
        advancedFraudSignalsEnabled={false}
      >
        <Text>root</Text>
      </StripeClientProvider>
    );
    await waitFor(() => expect(initialise).toHaveBeenCalledTimes(1));
    expect(configureNative).toHaveBeenCalledTimes(1);
    expect(configureNative).toHaveBeenCalledWith({
      threeDSecureParams: { timeout: 6 },
      advancedFraudSignalsEnabled: false,
    });
    expect(configureNative.mock.invocationCallOrder[0]).toBeLessThan(
      initialise.mock.invocationCallOrder[0]!
    );
  });

  it('configures again only when a prop value changes', async () => {
    const client = createStripeClient({ publishableKey: 'pk_root_change' });
    const view = render(
      <StripeClientProvider client={client} threeDSecure={{ timeout: 6 }}>
        <Text>root</Text>
      </StripeClientProvider>
    );
    await waitFor(() => expect(configureNative).toHaveBeenCalledTimes(1));

    view.rerender(
      <StripeClientProvider client={client} threeDSecure={{ timeout: 6 }}>
        <Text>root</Text>
      </StripeClientProvider>
    );
    expect(configureNative).toHaveBeenCalledTimes(1);

    view.rerender(
      <StripeClientProvider
        client={client}
        threeDSecure={{ timeout: 7 }}
        advancedFraudSignalsEnabled
      >
        <Text>root</Text>
      </StripeClientProvider>
    );
    await waitFor(() => expect(configureNative).toHaveBeenCalledTimes(2));
    expect(configureNative).toHaveBeenLastCalledWith({
      threeDSecureParams: { timeout: 7 },
      advancedFraudSignalsEnabled: true,
    });
    expect(initialise).toHaveBeenCalledTimes(1);
  });

  it('logs a native configure failure and still installs the client', async () => {
    configureNative.mockRejectedValueOnce(new Error('configure down'));
    const consoleError = jest
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    const client = createStripeClient({ publishableKey: 'pk_root_fail' });
    render(
      <StripeClientProvider client={client} advancedFraudSignalsEnabled>
        <Text>root</Text>
      </StripeClientProvider>
    );
    await waitFor(() =>
      expect(consoleError).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'FailedError',
          message: 'configure down',
        })
      )
    );
    expect(initialise).toHaveBeenCalledTimes(1);
  });

  it('configures again with the same props after a native configure failure', async () => {
    configureNative.mockRejectedValueOnce(new Error('configure down'));
    const consoleError = jest
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    const client = createStripeClient({ publishableKey: 'pk_root_retry' });
    const tree = () => (
      <StripeClientProvider client={client} threeDSecure={{ timeout: 6 }}>
        <Text>root</Text>
      </StripeClientProvider>
    );
    const view = render(tree());
    await waitFor(() => expect(consoleError).toHaveBeenCalledTimes(1));

    view.rerender(tree());
    await waitFor(() => expect(configureNative).toHaveBeenCalledTimes(2));
    expect(configureNative).toHaveBeenLastCalledWith({
      threeDSecureParams: { timeout: 6 },
    });
  });

  it('retries a failed configure with stable props when the next client installs', async () => {
    configureNative.mockRejectedValueOnce(new Error('configure down'));
    const consoleError = jest
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    const threeDSecure = { timeout: 7 };
    const first = createStripeClient({ publishableKey: 'pk_root_stable' });
    const tree = (client: StripeClient) => (
      <StripeClientProvider
        client={client}
        threeDSecure={threeDSecure}
        advancedFraudSignalsEnabled={false}
      >
        <Text>root</Text>
      </StripeClientProvider>
    );
    const view = render(tree(first));
    await waitFor(() => expect(consoleError).toHaveBeenCalledTimes(1));

    view.rerender(tree(first));
    await waitFor(() => expect(initialise).toHaveBeenCalledTimes(1));
    expect(configureNative).toHaveBeenCalledTimes(1);

    view.rerender(
      tree(createStripeClient({ publishableKey: 'pk_root_stable_next' }))
    );
    await waitFor(() => expect(configureNative).toHaveBeenCalledTimes(2));
    expect(configureNative).toHaveBeenLastCalledWith({
      threeDSecureParams: { timeout: 7 },
      advancedFraudSignalsEnabled: false,
    });

    view.rerender(
      tree(createStripeClient({ publishableKey: 'pk_root_stable_last' }))
    );
    await waitFor(() => expect(initialise).toHaveBeenCalledTimes(3));
    expect(configureNative).toHaveBeenCalledTimes(2);
  });

  it('ignores the props on a nested provider, logs once in development, and does not install', async () => {
    const consoleError = jest
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    const consoleWarn = jest
      .spyOn(console, 'warn')
      .mockImplementation(() => {});
    const outer = createStripeClient({ publishableKey: 'pk_nested_outer' });
    const inner = createStripeClient({ publishableKey: 'pk_nested_inner' });
    const nestedClientWarn =
      'StripeClientProvider: a nested provider changes only the client useStripeClient() returns. Legacy @stripe/stripe-react-native hooks inside it return client_mismatch when their client differs from the process client. Imperative legacy imports (not called through a hook) still run on the process client.';
    const tree = (timeout: number) => (
      <StripeClientProvider client={outer}>
        <StripeClientProvider
          client={inner}
          threeDSecure={{ timeout }}
          advancedFraudSignalsEnabled={false}
        >
          <Text>nested</Text>
        </StripeClientProvider>
      </StripeClientProvider>
    );
    const view = render(tree(6));
    await waitFor(() => expect(initialise).toHaveBeenCalledTimes(1));
    view.rerender(tree(7));

    expect(configureNative).not.toHaveBeenCalled();
    expect(consoleError.mock.calls).toEqual([[nestedMessage]]);
    expect(consoleWarn.mock.calls).toEqual([[nestedClientWarn]]);
    expect(
      initialise.mock.calls.map((call) => call[0]?.publishableKey)
    ).toEqual(['pk_nested_outer']);
  });

  it('names only the given prop on a nested provider', async () => {
    const consoleError = jest
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    const outer = createStripeClient({ publishableKey: 'pk_named_outer' });
    const inner = createStripeClient({ publishableKey: 'pk_named_inner' });
    render(
      <StripeClientProvider client={outer}>
        <StripeClientProvider client={inner} advancedFraudSignalsEnabled>
          <Text>nested</Text>
        </StripeClientProvider>
      </StripeClientProvider>
    );
    await waitFor(() => expect(initialise).toHaveBeenCalledTimes(1));
    expect(consoleError.mock.calls).toEqual([
      [
        'StripeClientProvider ignores advancedFraudSignalsEnabled on a nested provider; only the root StripeClientProvider applies them.',
      ],
    ]);
  });

  it('does not log for a nested provider outside development', async () => {
    const globals = globalThis as { __DEV__?: boolean };
    const dev = globals.__DEV__;
    globals.__DEV__ = false;
    const consoleError = jest
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    const consoleWarn = jest
      .spyOn(console, 'warn')
      .mockImplementation(() => {});
    try {
      const outer = createStripeClient({ publishableKey: 'pk_prod_outer' });
      const inner = createStripeClient({ publishableKey: 'pk_prod_inner' });
      render(
        <StripeClientProvider client={outer}>
          <StripeClientProvider client={inner} threeDSecure={{ timeout: 6 }}>
            <Text>nested</Text>
          </StripeClientProvider>
        </StripeClientProvider>
      );
      await waitFor(() => expect(initialise).toHaveBeenCalledTimes(1));
      expect(configureNative).not.toHaveBeenCalled();
      expect(consoleError).not.toHaveBeenCalled();
      expect(consoleWarn).not.toHaveBeenCalled();
    } finally {
      globals.__DEV__ = dev;
    }
  });

  it('nested providers call initialise only for the outer client', async () => {
    const outer = createStripeClient({ publishableKey: 'pk_outer_only' });
    const inner = createStripeClient({ publishableKey: 'pk_inner_only' });
    render(
      <StripeClientProvider client={outer}>
        <StripeClientProvider client={inner}>
          <Text>nested</Text>
        </StripeClientProvider>
      </StripeClientProvider>
    );
    await waitFor(() => expect(initialise).toHaveBeenCalledTimes(1));
    expect(
      initialise.mock.calls.map((call) => call[0]?.publishableKey)
    ).toEqual(['pk_outer_only']);
  });

  it("creates concurrent Radar sessions on each provider's client", async () => {
    createRadarSessionNative.mockImplementation(
      async (arg: { publishableKey: string }) => ({
        id: `rse_for_${arg.publishableKey}`,
      })
    );
    const outer = createStripeClient({ publishableKey: 'pk_outer' });
    const inner = createStripeClient({ publishableKey: 'pk_inner' });
    let outerClient: ReturnType<typeof useStripeClient> = null;
    let innerClient: ReturnType<typeof useStripeClient> = null;
    function OuterProbe() {
      outerClient = useStripeClient();
      return null;
    }
    function InnerProbe() {
      innerClient = useStripeClient();
      return null;
    }
    render(
      <StripeClientProvider client={outer}>
        <OuterProbe />
        <StripeClientProvider client={inner}>
          <InnerProbe />
        </StripeClientProvider>
      </StripeClientProvider>
    );
    await waitFor(() => expect(initialise).toHaveBeenCalledTimes(1));
    expect(outerClient).toBe(outer);
    expect(innerClient).toBe(inner);
    const [outerId, innerId] = await Promise.all([
      outerClient!.createRadarSession(),
      innerClient!.createRadarSession(),
    ]);
    expect(outerId).toBe('rse_for_pk_outer');
    expect(innerId).toBe('rse_for_pk_inner');
    expect(
      initialise.mock.calls.map((call) => call[0]?.publishableKey)
    ).toEqual(['pk_outer']);
  });

  it('reinstalls the remaining root client when the most recent root provider unmounts', async () => {
    const clientA = createStripeClient({ publishableKey: 'pk_root_A' });
    const clientB = createStripeClient({ publishableKey: 'pk_root_B' });
    function Tree({ showB }: { showB: boolean }) {
      return (
        <>
          <StripeClientProvider client={clientA}>
            <Text>A</Text>
          </StripeClientProvider>
          {showB ? (
            <StripeClientProvider client={clientB}>
              <Text>B</Text>
            </StripeClientProvider>
          ) : null}
        </>
      );
    }
    const view = render(<Tree showB={false} />);
    await waitFor(() => expect(initialise).toHaveBeenCalledTimes(1));
    view.rerender(<Tree showB />);
    await waitFor(() => expect(initialise).toHaveBeenCalledTimes(2));
    expect(
      initialise.mock.calls.map((call) => call[0]?.publishableKey)
    ).toEqual(['pk_root_A', 'pk_root_B']);
    view.rerender(<Tree showB={false} />);
    await waitFor(() => expect(initialise).toHaveBeenCalledTimes(3));
    expect(
      initialise.mock.calls.map((call) => call[0]?.publishableKey)
    ).toEqual(['pk_root_A', 'pk_root_B', 'pk_root_A']);
  });

  it('a root unmount replaces an earlier installStripeClient call', async () => {
    const clientA = createStripeClient({ publishableKey: 'pk_A' });
    const clientB = createStripeClient({ publishableKey: 'pk_B' });
    const clientX = createStripeClient({ publishableKey: 'pk_X' });
    function Tree({ showB }: { showB: boolean }) {
      return (
        <>
          <StripeClientProvider client={clientA}>
            <Text>A</Text>
          </StripeClientProvider>
          {showB ? (
            <StripeClientProvider client={clientB}>
              <Text>B</Text>
            </StripeClientProvider>
          ) : null}
        </>
      );
    }
    const view = render(<Tree showB={false} />);
    await waitFor(() => expect(initialise).toHaveBeenCalledTimes(1));
    view.rerender(<Tree showB />);
    await waitFor(() => expect(initialise).toHaveBeenCalledTimes(2));
    await installStripeClient(clientX);
    view.rerender(<Tree showB={false} />);
    await waitFor(() => expect(initialise).toHaveBeenCalledTimes(4));
    expect(
      initialise.mock.calls.map((call) => call[0]?.publishableKey)
    ).toEqual(['pk_A', 'pk_B', 'pk_X', 'pk_A']);
  });

  it("does not install another root's client when a root provider changes client", async () => {
    const clientA = createStripeClient({ publishableKey: 'pk_sibling_A' });
    const clientB = createStripeClient({ publishableKey: 'pk_sibling_B' });
    const clientC = createStripeClient({ publishableKey: 'pk_sibling_C' });
    function Tree({
      showB,
      bClient,
    }: {
      showB: boolean;
      bClient: StripeClient;
    }) {
      return (
        <>
          <StripeClientProvider client={clientA}>
            <Text>A</Text>
          </StripeClientProvider>
          {showB ? (
            <StripeClientProvider client={bClient}>
              <Text>B</Text>
            </StripeClientProvider>
          ) : null}
        </>
      );
    }
    const view = render(<Tree showB={false} bClient={clientB} />);
    await waitFor(() => expect(initialise).toHaveBeenCalledTimes(1));
    view.rerender(<Tree showB bClient={clientB} />);
    await waitFor(() => expect(initialise).toHaveBeenCalledTimes(2));
    view.rerender(<Tree showB bClient={clientC} />);
    await waitFor(() => expect(initialise).toHaveBeenCalledTimes(3));
    expect(
      initialise.mock.calls.map((call) => call[0]?.publishableKey)
    ).toEqual(['pk_sibling_A', 'pk_sibling_B', 'pk_sibling_C']);
  });

  it('installs once under StrictMode', async () => {
    const client = createStripeClient({ publishableKey: 'pk_strict' });
    render(
      <React.StrictMode>
        <StripeClientProvider client={client}>
          <Text>strict</Text>
        </StripeClientProvider>
      </React.StrictMode>
    );
    await waitFor(() => expect(initialise).toHaveBeenCalledTimes(1));
    expect(
      initialise.mock.calls.map((call) => call[0]?.publishableKey)
    ).toEqual(['pk_strict']);
  });

  it('does not warn for a nested provider with the same key and account', async () => {
    const consoleWarn = jest
      .spyOn(console, 'warn')
      .mockImplementation(() => {});
    const outer = createStripeClient({
      publishableKey: 'pk_same',
      stripeAccountId: 'acct_same',
    });
    const inner = createStripeClient({
      publishableKey: 'pk_same',
      stripeAccountId: 'acct_same',
    });
    render(
      <StripeClientProvider client={outer}>
        <StripeClientProvider client={inner}>
          <Text>nested</Text>
        </StripeClientProvider>
      </StripeClientProvider>
    );
    await waitFor(() => expect(initialise).toHaveBeenCalledTimes(1));
    expect(consoleWarn).not.toHaveBeenCalled();
  });

  it('does not warn for a nested provider outside development', async () => {
    const globals = globalThis as { __DEV__?: boolean };
    const dev = globals.__DEV__;
    globals.__DEV__ = false;
    const consoleWarn = jest
      .spyOn(console, 'warn')
      .mockImplementation(() => {});
    try {
      const outer = createStripeClient({
        publishableKey: 'pk_prod_warn_outer',
      });
      const inner = createStripeClient({
        publishableKey: 'pk_prod_warn_inner',
      });
      render(
        <StripeClientProvider client={outer}>
          <StripeClientProvider client={inner}>
            <Text>nested</Text>
          </StripeClientProvider>
        </StripeClientProvider>
      );
      await waitFor(() => expect(initialise).toHaveBeenCalledTimes(1));
      expect(consoleWarn).not.toHaveBeenCalled();
    } finally {
      globals.__DEV__ = dev;
    }
  });

  it('warns when a nested provider matches its parent but differs from the root', async () => {
    const consoleWarn = jest
      .spyOn(console, 'warn')
      .mockImplementation(() => {});
    const root = createStripeClient({ publishableKey: 'pk_two_level_root' });
    const middle = createStripeClient({
      publishableKey: 'pk_two_level_middle',
    });
    const inner = createStripeClient({ publishableKey: 'pk_two_level_middle' });
    const nestedClientWarn =
      'StripeClientProvider: a nested provider changes only the client useStripeClient() returns. Legacy @stripe/stripe-react-native hooks inside it return client_mismatch when their client differs from the process client. Imperative legacy imports (not called through a hook) still run on the process client.';
    render(
      <StripeClientProvider client={root}>
        <StripeClientProvider client={middle}>
          <StripeClientProvider client={inner}>
            <Text>deep</Text>
          </StripeClientProvider>
        </StripeClientProvider>
      </StripeClientProvider>
    );
    await waitFor(() => expect(initialise).toHaveBeenCalledTimes(1));
    expect(consoleWarn).toHaveBeenCalledWith(nestedClientWarn);
  });
});

describe('compareClientToProcessClient', () => {
  it('returns not_initialized when native Stripe has not been installed', () => {
    jest.isolateModules(() => {
      const {
        compareClientToProcessClient: compareIsolated,
        createStripeClient: createIsolated,
      } = require('../src/client') as typeof import('../src/client');
      const client = createIsolated({ publishableKey: 'pk_compare_none' });
      expect(compareIsolated(client)).toBe('not_initialized');
    });
  });

  it('returns match for the same key and account as the process client', async () => {
    const client = createStripeClient({
      publishableKey: 'pk_compare_match',
      stripeAccountId: 'acct_1',
    });
    await installStripeClient(client);
    expect(compareClientToProcessClient(client)).toBe('match');
    expect(
      compareClientToProcessClient(
        createStripeClient({
          publishableKey: 'pk_compare_match',
          stripeAccountId: 'acct_1',
        })
      )
    ).toBe('match');
  });

  it('returns mismatch when the publishable key differs', async () => {
    const installed = createStripeClient({ publishableKey: 'pk_installed' });
    await installStripeClient(installed);
    const other = createStripeClient({ publishableKey: 'pk_other' });
    expect(compareClientToProcessClient(other)).toBe('mismatch');
  });

  it('returns mismatch when only stripeAccountId differs with the same publishable key', async () => {
    const installed = createStripeClient({
      publishableKey: 'pk_account_only',
      stripeAccountId: 'acct_installed',
    });
    await installStripeClient(installed);
    const other = createStripeClient({
      publishableKey: 'pk_account_only',
      stripeAccountId: 'acct_other',
    });
    expect(compareClientToProcessClient(other)).toBe('mismatch');
  });

  it('returns match when installed client omits stripeAccountId and compared client passes empty string', async () => {
    const installed = createStripeClient({ publishableKey: 'pk_nil_account' });
    await installStripeClient(installed);
    const other = createStripeClient({
      publishableKey: 'pk_nil_account',
      stripeAccountId: '',
    });
    expect(compareClientToProcessClient(other)).toBe('match');
  });
});

describe('useLegacyClientGuard', () => {
  const mismatchShape = {
    code: 'Failed',
    stripeErrorCode: 'client_mismatch',
    message: expect.stringContaining('not the process client'),
  };

  it('returns client_mismatch under a nested provider whose key differs from the process client', async () => {
    const root = createStripeClient({ publishableKey: 'pk_legacy_root' });
    const nested = createStripeClient({ publishableKey: 'pk_legacy_nested' });
    const { result } = renderHook(() => useLegacyClientGuard(), {
      wrapper: ({ children }) => (
        <StripeClientProvider client={root}>
          <StripeClientProvider client={nested}>
            {children}
          </StripeClientProvider>
        </StripeClientProvider>
      ),
    });
    await waitFor(() => expect(initialise).toHaveBeenCalledTimes(1));
    expect(result.current.check()).toEqual(mismatchShape);
  });

  it('returns null under a root provider', async () => {
    const root = createStripeClient({ publishableKey: 'pk_legacy_root_only' });
    const { result } = renderHook(() => useLegacyClientGuard(), {
      wrapper: ({ children }) => (
        <StripeClientProvider client={root}>{children}</StripeClientProvider>
      ),
    });
    await waitFor(() => expect(initialise).toHaveBeenCalledTimes(1));
    expect(result.current.check()).toBeNull();
  });

  it('returns null under a nested provider with the same credentials as the process client', async () => {
    const root = createStripeClient({ publishableKey: 'pk_legacy_same' });
    const nested = createStripeClient({ publishableKey: 'pk_legacy_same' });
    const { result } = renderHook(() => useLegacyClientGuard(), {
      wrapper: ({ children }) => (
        <StripeClientProvider client={root}>
          <StripeClientProvider client={nested}>
            {children}
          </StripeClientProvider>
        </StripeClientProvider>
      ),
    });
    await waitFor(() => expect(initialise).toHaveBeenCalledTimes(1));
    expect(result.current.check()).toBeNull();
  });

  it('returns client_mismatch under a sibling root that is not the process client', async () => {
    const clientA = createStripeClient({
      publishableKey: 'pk_legacy_sibling_A',
    });
    const clientB = createStripeClient({
      publishableKey: 'pk_legacy_sibling_B',
    });
    const guards: {
      a: ReturnType<typeof useLegacyClientGuard> | null;
      b: ReturnType<typeof useLegacyClientGuard> | null;
    } = { a: null, b: null };
    function ProbeA() {
      guards.a = useLegacyClientGuard();
      return null;
    }
    function ProbeB() {
      guards.b = useLegacyClientGuard();
      return null;
    }
    function Tree({ showB }: { showB: boolean }) {
      return (
        <>
          <StripeClientProvider client={clientA}>
            <ProbeA />
          </StripeClientProvider>
          {showB ? (
            <StripeClientProvider client={clientB}>
              <ProbeB />
            </StripeClientProvider>
          ) : null}
        </>
      );
    }
    const view = render(<Tree showB={false} />);
    await waitFor(() => {
      expect(initialise).toHaveBeenCalledTimes(1);
      expect(guards.a).not.toBeNull();
    });
    view.rerender(<Tree showB />);
    await waitFor(() => {
      expect(initialise).toHaveBeenCalledTimes(2);
      expect(guards.b).not.toBeNull();
    });
    expect(guards.a?.check()).toEqual(mismatchShape);
    expect(guards.b?.check()).toBeNull();
  });

  it('returns client_mismatch under root A while a switch to root B is in flight', async () => {
    const clientA = createStripeClient({
      publishableKey: 'pk_legacy_switch_A',
    });
    const clientB = createStripeClient({
      publishableKey: 'pk_legacy_switch_B',
    });
    let resolveB!: () => void;
    const deferredB = new Promise<void>((resolve) => {
      resolveB = resolve;
    });
    const guards: {
      a: ReturnType<typeof useLegacyClientGuard> | null;
      b: ReturnType<typeof useLegacyClientGuard> | null;
    } = { a: null, b: null };
    function ProbeA() {
      guards.a = useLegacyClientGuard();
      return null;
    }
    function ProbeB() {
      guards.b = useLegacyClientGuard();
      return null;
    }
    function Tree({ showB }: { showB: boolean }) {
      return (
        <>
          <StripeClientProvider client={clientA}>
            <ProbeA />
          </StripeClientProvider>
          {showB ? (
            <StripeClientProvider client={clientB}>
              <ProbeB />
            </StripeClientProvider>
          ) : null}
        </>
      );
    }
    const view = render(<Tree showB={false} />);
    await waitFor(() => {
      expect(initialise).toHaveBeenCalledTimes(1);
      expect(guards.a).not.toBeNull();
    });

    initialise.mockImplementationOnce(() => deferredB);
    view.rerender(<Tree showB />);
    await waitFor(() => expect(initialise).toHaveBeenCalledTimes(2));
    expect(guards.a?.check()).toEqual(mismatchShape);

    resolveB();
    await waitFor(() => {
      expect(guards.b).not.toBeNull();
    });
    expect(guards.b?.check()).toBeNull();
  });

  it('returns client_mismatch under root B when core initialise rejects during a switch from A', async () => {
    const clientA = createStripeClient({
      publishableKey: 'pk_legacy_reject_A',
    });
    const clientB = createStripeClient({
      publishableKey: 'pk_legacy_reject_B',
    });
    const guards: {
      a: ReturnType<typeof useLegacyClientGuard> | null;
      b: ReturnType<typeof useLegacyClientGuard> | null;
    } = { a: null, b: null };
    function ProbeA() {
      guards.a = useLegacyClientGuard();
      return null;
    }
    function ProbeB() {
      guards.b = useLegacyClientGuard();
      return null;
    }
    function Tree({ showB }: { showB: boolean }) {
      return (
        <>
          <StripeClientProvider client={clientA}>
            <ProbeA />
          </StripeClientProvider>
          {showB ? (
            <StripeClientProvider client={clientB}>
              <ProbeB />
            </StripeClientProvider>
          ) : null}
        </>
      );
    }
    const view = render(<Tree showB={false} />);
    await waitFor(() => {
      expect(initialise).toHaveBeenCalledTimes(1);
      expect(guards.a).not.toBeNull();
    });

    initialise.mockRejectedValueOnce(new Error('native down'));
    jest.spyOn(console, 'error').mockImplementation(() => {});
    view.rerender(<Tree showB />);
    await waitFor(() => {
      expect(initialise).toHaveBeenCalledTimes(2);
      expect(guards.b).not.toBeNull();
    });
    expect(guards.b?.check()).toEqual(mismatchShape);
    expect(compareClientToProcessClient(clientA)).toBe('match');
  });

  it('returns null under a nested provider when no client is installed', async () => {
    const reactModule = jest.requireActual('react');
    const reactNative = jest.requireActual('react-native');
    const jsxRuntime = jest.requireActual('react/jsx-runtime');
    const jsxDevRuntime = jest.requireActual('react/jsx-dev-runtime');
    await jest.isolateModulesAsync(async () => {
      jest.doMock('react', () => reactModule);
      jest.doMock('react/jsx-runtime', () => jsxRuntime);
      jest.doMock('react/jsx-dev-runtime', () => jsxDevRuntime);
      jest.doMock('react-native', () => reactNative);
      try {
        const {
          compareClientToProcessClient: compareIsolated,
          createStripeClient: createIsolated,
          StripeClientProvider: IsolatedProvider,
          useLegacyClientGuard: useGuardIsolated,
        } = require('../src/client') as typeof import('../src/client');

        initialise.mockRejectedValueOnce(new Error('native down'));
        jest.spyOn(console, 'error').mockImplementation(() => {});
        jest.spyOn(console, 'warn').mockImplementation(() => {});
        const root = createIsolated({
          publishableKey: 'pk_legacy_not_installed',
        });
        const nested = createIsolated({
          publishableKey: 'pk_legacy_not_installed_nested',
        });
        const guard: {
          current: ReturnType<typeof useGuardIsolated> | null;
        } = { current: null };
        function Probe() {
          guard.current = useGuardIsolated();
          return <Text>child</Text>;
        }
        const view = render(
          <IsolatedProvider client={root}>
            <IsolatedProvider client={nested}>
              <Probe />
            </IsolatedProvider>
          </IsolatedProvider>
        );
        await waitFor(() => expect(view.getByText('child')).toBeTruthy());
        expect(guard.current?.check()).toBeNull();
        expect(compareIsolated(nested)).toBe('not_initialized');
      } finally {
        jest.unmock('react');
        jest.unmock('react/jsx-runtime');
        jest.unmock('react/jsx-dev-runtime');
        jest.unmock('react-native');
      }
    });
  });
});

describe('useStripeClient', () => {
  it('returns null outside a provider', () => {
    const { result } = renderHook(() => useStripeClient());
    expect(result.current).toBeNull();
  });

  it('returns the provider client, including an inner provider', async () => {
    const outer = createStripeClient({ publishableKey: 'pk_outer' });
    const inner = createStripeClient({ publishableKey: 'pk_inner' });
    const { result } = renderHook(() => useStripeClient(), {
      wrapper: ({ children }) => (
        <StripeClientProvider client={outer}>
          <StripeClientProvider client={inner}>{children}</StripeClientProvider>
        </StripeClientProvider>
      ),
    });
    await waitFor(() => expect(result.current).toBe(inner));
  });
});
