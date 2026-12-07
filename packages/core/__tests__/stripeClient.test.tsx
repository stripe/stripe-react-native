import React from 'react';
import {
  AppRegistry,
  NativeModules,
  Platform,
  Text,
  TurboModuleRegistry,
} from 'react-native';
import { render, renderHook, waitFor } from '@testing-library/react-native';
import {
  createStripeClient,
  StripeClientProvider,
  useStripeClient,
} from '../src/client';
import {
  CanceledError,
  FailedError,
  TimeoutError,
  UnknownError,
} from '../src/errors';
import {
  createStripeClient as createStripeClientFromPackage,
  installStripeClient,
  NavigationBarStyle,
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
  []
>(async () => ({ id: 'rse_123' }));
const onrampInitialise = jest.fn<Promise<void>, [Record<string, unknown>]>(
  async () => undefined
);

function stripeNative() {
  return {
    initialise,
    createRadarSession: createRadarSessionNative,
  };
}

beforeEach(() => {
  initialise.mockClear();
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
    const threeDSecure = { timeout: 5, accentColor: '#123456' };
    const client = createStripeClient({
      publishableKey: 'pk_test_client',
      stripeAccountId: 'acct_123',
      iosMerchantIdentifier: 'merchant.com.example',
      iosUrlScheme: 'myapp',
      threeDSecure,
      advancedFraudSignalsEnabled: false,
    });

    expect(Object.isFrozen(client)).toBe(true);
    expect(client).toEqual(
      expect.objectContaining({
        publishableKey: 'pk_test_client',
        stripeAccountId: 'acct_123',
        iosMerchantIdentifier: 'merchant.com.example',
        iosUrlScheme: 'myapp',
        threeDSecure,
        advancedFraudSignalsEnabled: false,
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
    expect(client.threeDSecure).toBeUndefined();
    expect(client.advancedFraudSignalsEnabled).toBeUndefined();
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

  it('sends the client to native and returns the Radar session id', async () => {
    const client = createStripeClient({
      publishableKey: 'pk_test_radar',
      stripeAccountId: 'acct_radar',
      iosMerchantIdentifier: 'merchant.com.example',
      iosUrlScheme: 'myapp',
      threeDSecure: { timeout: 4 },
      advancedFraudSignalsEnabled: false,
    });

    await expect(client.createRadarSession()).resolves.toBe('rse_123');
    expect(initialise).toHaveBeenCalledTimes(1);
    expect(initialise).toHaveBeenCalledWith({
      publishableKey: 'pk_test_radar',
      stripeAccountId: 'acct_radar',
      threeDSecureParams: { timeout: 4 },
      urlScheme: 'myapp',
      merchantIdentifier: 'merchant.com.example',
      advancedFraudSignalsEnabled: false,
      appInfo: client.appInfo,
    });
    expect(initialise.mock.calls[0][0]).not.toHaveProperty(
      'setReturnUrlSchemeOnAndroid'
    );
    expect(createRadarSessionNative).toHaveBeenCalledTimes(1);
    expect(TurboModuleRegistry.get).not.toHaveBeenCalled();
    expect(AppRegistry.registerHeadlessTask).not.toHaveBeenCalled();
  });

  it('forwards the Android return-url opt-in', async () => {
    const client = createStripeClient({
      publishableKey: 'pk_test_return_url',
      iosUrlScheme: 'myapp',
      setReturnUrlSchemeOnAndroid: true,
    });
    await client.createRadarSession();
    expect(initialise).toHaveBeenCalledWith({
      publishableKey: 'pk_test_return_url',
      urlScheme: 'myapp',
      setReturnUrlSchemeOnAndroid: true,
      appInfo: client.appInfo,
    });
  });

  it('omits unset native fields and still sends a false fraud-signals flag', async () => {
    const client = createStripeClient({
      publishableKey: 'pk_test_sparse',
      advancedFraudSignalsEnabled: true,
    });
    await client.createRadarSession();
    expect(initialise).toHaveBeenCalledWith({
      publishableKey: 'pk_test_sparse',
      advancedFraudSignalsEnabled: true,
      appInfo: client.appInfo,
    });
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
      expect(initialise).toHaveBeenCalledTimes(1);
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
    await expect(client.createRadarSession()).rejects.toMatchObject({
      code: 'WebUnsupported',
      name: 'StripeWebUnsupportedError',
    });
    await expect(client.createRadarSession()).rejects.toThrow(
      /not supported on web/
    );
    expect(initialise).not.toHaveBeenCalled();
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

    await client.createRadarSession();
    await client.createRadarSession();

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

  it('installs once when installStripeClient and createRadarSession share a client', async () => {
    const client = createStripeClient({
      publishableKey: 'pk_test_install',
      iosMerchantIdentifier: 'merchant.com.example',
      iosUrlScheme: 'myapp',
    });
    await installStripeClient(client);
    await expect(client.createRadarSession()).resolves.toBe('rse_123');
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
    await first.createRadarSession();
    await second.createRadarSession();
    await first.createRadarSession();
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
      threeDSecure: { timeout: 3, label: { headingTextColor: '#000000' } },
    };
    const first = createStripeClient(options);
    const second = createStripeClient({
      ...options,
      threeDSecure: { timeout: 3, label: { headingTextColor: '#000000' } },
    });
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
      threeDSecureParams: {
        timeout: 3,
        label: { headingTextColor: '#000000' },
      },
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
      createStripeClient({ ...base, threeDSecure: { timeout: 7 } }),
      createStripeClient({ ...base, threeDSecure: { timeout: 8 } }),
      createStripeClient({ ...base, advancedFraudSignalsEnabled: false }),
    ];
    for (const client of clients) {
      await installStripeClient(client);
    }

    const expected = [
      { publishableKey: 'pk_config_change' },
      { publishableKey: 'pk_config_change', stripeAccountId: 'acct_changed' },
      { publishableKey: 'pk_config_change', urlScheme: 'otherapp' },
      {
        publishableKey: 'pk_config_change',
        threeDSecureParams: { timeout: 7 },
      },
      {
        publishableKey: 'pk_config_change',
        threeDSecureParams: { timeout: 8 },
      },
      {
        publishableKey: 'pk_config_change',
        advancedFraudSignalsEnabled: false,
      },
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

  it('retries native initialise after a failure and skips it after success', async () => {
    initialise.mockRejectedValueOnce(new Error('native down'));
    const client = createStripeClient({ publishableKey: 'pk_retry' });
    const nativeFailure = await client.createRadarSession().then(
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
    await expect(client.createRadarSession()).resolves.toBe('rse_123');
    await expect(client.createRadarSession()).resolves.toBe('rse_123');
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
    await client.createRadarSession();
    expect(TurboModuleRegistry.get).toHaveBeenCalledWith('OnrampSdk');
    expect(onrampInitialise).not.toHaveBeenCalled();
    expect(initialise).toHaveBeenCalledTimes(1);
  });
});

describe('StripeClientProvider', () => {
  it('installs the client without re-rendering and installs again for a new client', async () => {
    const first = createStripeClient({ publishableKey: 'pk_first' });
    let renders = 0;
    function Child() {
      renders += 1;
      return <Text>child</Text>;
    }
    const view = render(
      <StripeClientProvider client={first}>
        <Child />
      </StripeClientProvider>
    );

    await waitFor(() => expect(initialise).toHaveBeenCalledTimes(1));
    expect(initialise).toHaveBeenCalledWith({
      publishableKey: 'pk_first',
      appInfo: first.appInfo,
    });
    expect(createRadarSessionNative).not.toHaveBeenCalled();
    const rendersAfterInstall = renders;
    await Promise.resolve();
    expect(renders).toBe(rendersAfterInstall);

    view.rerender(
      <StripeClientProvider client={first}>
        <Child />
      </StripeClientProvider>
    );
    expect(initialise).toHaveBeenCalledTimes(1);

    const second = createStripeClient({ publishableKey: 'pk_second' });
    view.rerender(
      <StripeClientProvider client={second}>
        <Child />
      </StripeClientProvider>
    );
    await waitFor(() => expect(initialise).toHaveBeenCalledTimes(2));
    expect(initialise.mock.calls[1]?.[0]).toEqual(
      expect.objectContaining({ publishableKey: 'pk_second' })
    );
  });

  it('stays mounted when native configuration fails', async () => {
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
    await waitFor(() => expect(initialise).toHaveBeenCalledTimes(1));
    expect(view.getByText('still here')).toBeTruthy();
    expect(consoleError).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'FailedError',
        code: 'Failed',
        message: 'native down',
      })
    );
  });

  it('keeps children mounted on web and does not call native initialise', async () => {
    Platform.OS = 'web';
    const consoleError = jest
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    const client = createStripeClient({ publishableKey: 'pk_web_provider' });
    const view = render(
      <StripeClientProvider client={client}>
        <Text>web child</Text>
      </StripeClientProvider>
    );
    await waitFor(() =>
      expect(consoleError).toHaveBeenCalledWith(
        expect.objectContaining({
          code: 'WebUnsupported',
          name: 'StripeWebUnsupportedError',
        })
      )
    );
    expect(initialise).not.toHaveBeenCalled();
    expect(view.getByText('web child')).toBeTruthy();
  });
});

describe('useStripeClient', () => {
  it('returns null outside a provider', () => {
    const { result } = renderHook(() => useStripeClient());
    expect(result.current).toBeNull();
  });

  it('returns the provider client, including an inner provider', () => {
    const outer = createStripeClient({ publishableKey: 'pk_outer' });
    const inner = createStripeClient({ publishableKey: 'pk_inner' });
    const { result } = renderHook(() => useStripeClient(), {
      wrapper: ({ children }) => (
        <StripeClientProvider client={outer}>
          <StripeClientProvider client={inner}>{children}</StripeClientProvider>
        </StripeClientProvider>
      ),
    });
    expect(result.current).toBe(inner);
  });
});
