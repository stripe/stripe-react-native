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
  createStripeClient,
  StripeClientProvider,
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

const nativeError = {
  code: 'Failed',
  message: 'native resolved error',
  localizedMessage: 'native resolved error',
};

const initialise = jest.fn<
  Promise<{ error?: typeof nativeError } | void>,
  [Record<string, unknown>]
>(async () => undefined);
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
const configureNative = jest.fn<
  Promise<{ error?: typeof nativeError } | void>,
  [Record<string, unknown>]
>(async () => undefined);
const onrampInitialise = jest.fn<
  Promise<{ error?: typeof nativeError } | void>,
  [Record<string, unknown>]
>(async () => undefined);

const getConstantsNative = jest.fn(() => ({
  API_VERSIONS: { CORE: '2020-03-02', ISSUING: '2020-03-02' },
  SYSTEM_INFO: {
    sdkVersion: '26.16.1',
    osVersion: '18.0',
    deviceType: 'iPhone',
    appName: 'bridge',
    appVersion: '1.0',
    isNewArchitecture: true,
    reactNativeVersion: '0.87.0',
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
    if (name !== 'StripeCoreSdk') {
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

  it('rejects when native initialise resolves an error and does not cache the failed install', async () => {
    initialise.mockResolvedValueOnce({ error: nativeError });
    const client = createStripeClient({
      publishableKey: 'pk_install_resolved_error',
    });
    const error = await installStripeClient(client).then(
      () => {
        throw new Error('expected an initialise failure');
      },
      (caught: unknown) => caught
    );
    expect(error).toBeInstanceOf(FailedError);
    expect(error).toMatchObject({
      code: 'Failed',
      message: 'native resolved error',
    });
    expect(initialise).toHaveBeenCalledTimes(1);

    await installStripeClient(client);
    expect(initialise).toHaveBeenCalledTimes(2);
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

  it('maps a native configure result with an error to a Stripe error', async () => {
    configureNative.mockResolvedValueOnce({ error: nativeError });
    const error = await configureStripe({ threeDSecure: { timeout: 5 } }).then(
      () => {
        throw new Error('expected a configure failure');
      },
      (caught: unknown) => caught
    );
    expect(error).toBeInstanceOf(FailedError);
    expect(error).toMatchObject({
      code: 'Failed',
      message: 'native resolved error',
    });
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

  it('renders children after initialise resolves an error and does not skip a later install of the same client', async () => {
    initialise.mockResolvedValueOnce({ error: nativeError });
    const consoleError = jest
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    const client = createStripeClient({
      publishableKey: 'pk_provider_resolved_error',
    });
    const view = render(
      <StripeClientProvider client={client}>
        <Text>still here after resolved error</Text>
      </StripeClientProvider>
    );
    expect(view.queryByText('still here after resolved error')).toBeNull();
    await waitFor(() => expect(initialise).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(view.getByText('still here after resolved error')).toBeTruthy()
    );
    expect(consoleError).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'FailedError',
        code: 'Failed',
        message: 'native resolved error',
      })
    );

    await installStripeClient(client);
    expect(initialise).toHaveBeenCalledTimes(2);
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

  it('configures again with the same props after native configure resolves an error', async () => {
    configureNative.mockResolvedValueOnce({ error: nativeError });
    const consoleError = jest
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    const client = createStripeClient({
      publishableKey: 'pk_root_retry_resolved_error',
    });
    const tree = () => (
      <StripeClientProvider client={client} threeDSecure={{ timeout: 6 }}>
        <Text>root</Text>
      </StripeClientProvider>
    );
    const view = render(tree());
    await waitFor(() => expect(consoleError).toHaveBeenCalledTimes(1));
    expect(consoleError).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'FailedError',
        message: 'native resolved error',
      })
    );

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
      'StripeClientProvider: a nested provider changes only the client useStripeClient() returns. Imperative legacy imports still run on the process client.';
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
