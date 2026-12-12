import { Platform, TurboModuleRegistry } from 'react-native';
import { act, renderHook } from '@testing-library/react-native';
import {
  CanceledError,
  FailedError,
  createStripeClient,
  installStripeClient,
  resolveClientArgs,
  useStripeClient,
  type StripeClient,
} from '@stripe/react-native-core';
import * as api from '../src';

jest.mock('@stripe/react-native-core', () => {
  const actual = jest.requireActual('@stripe/react-native-core');
  return {
    ...actual,
    installStripeClient: jest.fn(async () => undefined),
    useStripeClient: jest.fn(() => null),
  };
});

const install = installStripeClient as jest.MockedFunction<
  typeof installStripeClient
>;
const contextClient = useStripeClient as jest.MockedFunction<
  typeof useStripeClient
>;
const getEnforcing = TurboModuleRegistry.getEnforcing.bind(TurboModuleRegistry);

const native = {
  collectFinancialConnectionsAccounts: jest.fn(),
  collectBankAccountToken: jest.fn(),
  collectBankAccount: jest.fn(),
  verifyMicrodeposits: jest.fn(),
  setFinancialConnectionsForceNativeFlow: jest.fn(),
  addListener: jest.fn(),
  removeListeners: jest.fn(),
};

const session = {
  id: 'fcsess_123',
  clientSecret: 'fcsess_secret',
  livemode: false,
  accounts: [],
};
const paymentIntent = { id: 'pi_123', clientSecret: 'pi_secret' };
const setupIntent = { id: 'seti_123', clientSecret: 'seti_secret' };

function client(publishableKey: string): StripeClient {
  return createStripeClient({ publishableKey });
}

function nativeClient(stripe: StripeClient) {
  return resolveClientArgs(stripe);
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(() => {
  Platform.OS = 'android';
  install.mockReset();
  install.mockResolvedValue(undefined);
  contextClient.mockReset();
  contextClient.mockReturnValue(null);
  Object.values(native).forEach((method) => method.mockReset());
  jest.spyOn(TurboModuleRegistry, 'getEnforcing').mockImplementation(((
    name: string
  ) => {
    if (name === 'StripeFinancialConnections') {
      return native;
    }
    return getEnforcing(name);
  }) as typeof TurboModuleRegistry.getEnforcing);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('financial connections sheet hooks', () => {
  it('does not export the removed combined sheet hook or intent confirm', () => {
    expect(api).not.toHaveProperty('useFinancialConnectionsSheet');
    expect(api).not.toHaveProperty('confirmPayment');
    expect(api).not.toHaveProperty('retrievePaymentIntent');
    expect(api).not.toHaveProperty('confirmSetupIntent');
    expect(api).not.toHaveProperty('retrieveSetupIntent');
  });

  it('stays idle and does not load while disabled', async () => {
    const getConfiguration = jest.fn(async () => ({
      clientSecret: 'fcsess_secret',
    }));
    const stripe = client('pk_idle');
    const { result } = renderHook(() =>
      api.useFinancialConnectionsAccountsSheet({
        client: stripe,
        enabled: false,
        getConfiguration,
      })
    );
    expect(result.current.status).toBe('idle');
    expect(result.current.error).toBeNull();
    expect(getConfiguration).not.toHaveBeenCalled();
    await expect(result.current.present()).rejects.toMatchObject({
      code: 'Failed',
      message: 'useFinancialConnectionsAccountsSheet is disabled.',
    });
    await expect(result.current.reload()).rejects.toMatchObject({
      message: 'useFinancialConnectionsAccountsSheet is disabled.',
    });
    expect(getConfiguration).not.toHaveBeenCalled();
  });

  it('loads from the passed client, presents the session, and reloads a new secret', async () => {
    native.collectFinancialConnectionsAccounts.mockResolvedValue({ session });
    const outer = client('pk_outer');
    const inner = client('pk_inner');
    contextClient.mockReturnValue(outer);
    const firstConfiguration = jest.fn(async () => ({
      clientSecret: 'fcsess_first',
      style: 'alwaysLight' as const,
    }));
    const secondConfiguration = jest.fn(async () => ({
      clientSecret: 'fcsess_second',
      style: 'alwaysDark' as const,
    }));
    const { result, rerender } = renderHook(
      (props: { getConfiguration: () => Promise<{ clientSecret: string }> }) =>
        api.useFinancialConnectionsAccountsSheet({
          client: inner,
          getConfiguration: props.getConfiguration,
        }),
      { initialProps: { getConfiguration: firstConfiguration } }
    );
    await flush();
    expect(result.current.status).toBe('ready');
    expect(result.current.error).toBeNull();
    expect(firstConfiguration).toHaveBeenCalledTimes(1);
    expect(install).not.toHaveBeenCalled();

    let resolveNative: (value: unknown) => void = () => undefined;
    native.collectFinancialConnectionsAccounts.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveNative = resolve;
        })
    );
    let presented: Promise<unknown> = Promise.resolve();
    act(() => {
      presented = result.current.present();
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(result.current.status).toBe('presenting');
    await act(async () => {
      resolveNative({ session });
      await presented;
    });
    await expect(presented).resolves.toEqual({ session });
    expect(result.current.status).toBe('idle');
    expect(result.current.error).toBeNull();
    await expect(result.current.present()).rejects.toMatchObject({
      code: 'Failed',
      message: 'useFinancialConnectionsAccountsSheet is not ready.',
    });
    expect(native.collectFinancialConnectionsAccounts).toHaveBeenCalledTimes(1);
    expect(native.collectFinancialConnectionsAccounts).toHaveBeenCalledWith(
      'fcsess_first',
      { style: 'alwaysLight' },
      nativeClient(inner)
    );
    expect(install).not.toHaveBeenCalled();

    rerender({ getConfiguration: secondConfiguration });
    await flush();
    expect(firstConfiguration).toHaveBeenCalledTimes(1);
    expect(secondConfiguration).not.toHaveBeenCalled();

    native.collectFinancialConnectionsAccounts.mockResolvedValue({ session });
    let reloaded: Promise<void> = Promise.resolve();
    act(() => {
      reloaded = result.current.reload();
    });
    await act(async () => {
      await reloaded;
    });
    expect(secondConfiguration).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe('ready');
    await act(async () => {
      await result.current.present();
    });
    expect(native.collectFinancialConnectionsAccounts).toHaveBeenLastCalledWith(
      'fcsess_second',
      { style: 'alwaysDark' },
      nativeClient(inner)
    );
  });

  it('reports a load failure, a missing client, and a non-Error rejection', async () => {
    const stripe = client('pk_load');
    const failed = renderHook(() =>
      api.useFinancialConnectionsAccountsSheet({
        client: stripe,
        getConfiguration: async () => {
          throw new FailedError('secret expired');
        },
      })
    );
    await flush();
    expect(failed.result.current.status).toBe('error');
    expect(failed.result.current.error).toMatchObject({
      code: 'Failed',
      message: 'secret expired',
    });
    await expect(failed.result.current.present()).rejects.toMatchObject({
      message: 'useFinancialConnectionsAccountsSheet is not ready.',
    });

    const missing = renderHook(() =>
      api.useFinancialConnectionsTokenSheet({
        getConfiguration: async () => ({ clientSecret: 'fcsess_secret' }),
      })
    );
    await flush();
    expect(missing.result.current.status).toBe('error');
    expect(missing.result.current.error).toMatchObject({
      message:
        'useFinancialConnectionsTokenSheet requires a StripeClient. Pass { client } or mount StripeClientProvider.',
    });

    const wrapped = renderHook(() =>
      api.useCollectBankAccountForPayment({
        client: stripe,
        getConfiguration: async () => {
          throw 'nope';
        },
      })
    );
    await flush();
    expect(wrapped.result.current.error).toMatchObject({
      code: 'Failed',
      message: 'The operation failed',
    });
  });

  it('uses the context client and returns to ready when present throws', async () => {
    const stripe = client('pk_context');
    contextClient.mockReturnValue(stripe);
    native.collectBankAccountToken.mockResolvedValue(canceledEnvelope());
    const { result } = renderHook(() =>
      api.useFinancialConnectionsTokenSheet({
        getConfiguration: async () => ({ clientSecret: 'fcsess_secret' }),
      })
    );
    await flush();
    expect(result.current.status).toBe('ready');
    await act(async () => {
      await expect(result.current.present()).rejects.toBeInstanceOf(
        CanceledError
      );
    });
    expect(result.current.status).toBe('ready');
    expect(result.current.error).toBeNull();
    expect(install).not.toHaveBeenCalled();
    expect(native.collectBankAccountToken).toHaveBeenCalledWith(
      'fcsess_secret',
      {},
      nativeClient(stripe)
    );
  });

  it('presents payment and setup bank account collection', async () => {
    const stripe = client('pk_collect');
    native.collectBankAccount.mockResolvedValueOnce({ paymentIntent });
    const payment = renderHook(() =>
      api.useCollectBankAccountForPayment({
        client: stripe,
        getConfiguration: async () => ({
          clientSecret: 'pi_secret',
          paymentMethodType: 'USBankAccount',
          paymentMethodData: { billingDetails: { name: 'Jane Doe' } },
        }),
      })
    );
    await flush();
    await act(async () => {
      await expect(payment.result.current.present()).resolves.toEqual(
        paymentIntent
      );
    });
    expect(native.collectBankAccount).toHaveBeenCalledWith(
      true,
      'pi_secret',
      {
        paymentMethodType: 'USBankAccount',
        paymentMethodData: { billingDetails: { name: 'Jane Doe' } },
      },
      nativeClient(stripe)
    );

    native.collectBankAccount.mockResolvedValueOnce({ setupIntent });
    const setup = renderHook(() =>
      api.useCollectBankAccountForSetup({
        client: stripe,
        getConfiguration: async () => ({
          clientSecret: 'seti_secret',
          paymentMethodType: 'USBankAccount',
          paymentMethodData: {
            billingDetails: { name: 'Jane Doe', email: 'jane@example.com' },
          },
        }),
      })
    );
    await flush();
    await act(async () => {
      await expect(setup.result.current.present()).resolves.toEqual(
        setupIntent
      );
    });
    expect(native.collectBankAccount).toHaveBeenLastCalledWith(
      false,
      'seti_secret',
      {
        paymentMethodType: 'USBankAccount',
        paymentMethodData: {
          billingDetails: { name: 'Jane Doe', email: 'jane@example.com' },
        },
      },
      nativeClient(stripe)
    );
  });

  it('keeps the newer secret when an older load resolves after reload', async () => {
    const resolvers: Array<(value: { clientSecret: string }) => void> = [];
    const stripe = client('pk_stale_ok');
    const { result } = renderHook(() =>
      api.useFinancialConnectionsAccountsSheet({
        client: stripe,
        getConfiguration: () =>
          new Promise((resolve) => {
            resolvers.push(resolve);
          }),
      })
    );
    let reloaded: Promise<void> = Promise.resolve();
    act(() => {
      reloaded = result.current.reload();
    });
    native.collectFinancialConnectionsAccounts.mockResolvedValue({ session });
    await act(async () => {
      resolvers[0]?.({ clientSecret: 'fcsess_stale' });
      await Promise.resolve();
    });
    await act(async () => {
      resolvers[1]?.({ clientSecret: 'fcsess_fresh' });
      await reloaded;
    });
    expect(result.current.status).toBe('ready');
    await act(async () => {
      await result.current.present();
    });
    expect(native.collectFinancialConnectionsAccounts).toHaveBeenCalledWith(
      'fcsess_fresh',
      {},
      nativeClient(stripe)
    );
  });

  it('ignores a configuration that rejects after unmount', async () => {
    let rejectConfiguration: (error: Error) => void = () => undefined;
    const { unmount } = renderHook(() =>
      api.useFinancialConnectionsAccountsSheet({
        client: client('pk_unmount_err'),
        getConfiguration: () =>
          new Promise((_resolve, reject) => {
            rejectConfiguration = reject;
          }),
      })
    );
    unmount();
    await act(async () => {
      rejectConfiguration(new Error('late failure'));
      await Promise.resolve();
    });
    expect(native.collectFinancialConnectionsAccounts).not.toHaveBeenCalled();
  });

  it('ignores a configuration that resolves after unmount', async () => {
    let resolveConfiguration: (value: { clientSecret: string }) => void = () =>
      undefined;
    const { unmount } = renderHook(() =>
      api.useFinancialConnectionsAccountsSheet({
        client: client('pk_unmount'),
        getConfiguration: () =>
          new Promise((resolve) => {
            resolveConfiguration = resolve;
          }),
      })
    );
    unmount();
    await act(async () => {
      resolveConfiguration({ clientSecret: 'fcsess_late' });
      await Promise.resolve();
    });
    expect(native.collectFinancialConnectionsAccounts).not.toHaveBeenCalled();
  });

  it('starts loading when enabled flips on', async () => {
    const getConfiguration = jest.fn(async () => ({
      clientSecret: 'fcsess_secret',
    }));
    const stripe = client('pk_enable');
    const { result, rerender } = renderHook(
      (props: { enabled: boolean }) =>
        api.useFinancialConnectionsAccountsSheet({
          client: stripe,
          enabled: props.enabled,
          getConfiguration,
        }),
      { initialProps: { enabled: false } }
    );
    expect(result.current.status).toBe('idle');
    rerender({ enabled: true });
    await flush();
    expect(getConfiguration).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe('ready');
  });

  describe('when a present settles after the configuration changed', () => {
    type Configuration = { clientSecret: string };

    function deferred<T>() {
      let resolve: (value: T) => void = () => undefined;
      let reject: (error: Error) => void = () => undefined;
      const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      return { promise, resolve, reject };
    }

    function pendingNative() {
      const flow = deferred<unknown>();
      native.collectFinancialConnectionsAccounts.mockImplementationOnce(
        () => flow.promise
      );
      return flow;
    }

    function startPresent(present: () => Promise<unknown>) {
      let presented: Promise<unknown> = Promise.resolve();
      act(() => {
        presented = present();
        presented.catch(() => undefined);
      });
      return presented;
    }

    it('keeps loading through a reload and presents the reloaded secret', async () => {
      const loads = [deferred<Configuration>(), deferred<Configuration>()];
      let calls = 0;
      const stripe = client('pk_present_reload');
      const { result } = renderHook(() =>
        api.useFinancialConnectionsAccountsSheet({
          client: stripe,
          getConfiguration: () => loads[calls++]!.promise,
        })
      );
      await act(async () => {
        loads[0]!.resolve({ clientSecret: 'fcsess_first' });
      });
      expect(result.current.status).toBe('ready');

      const flow = pendingNative();
      const presented = startPresent(result.current.present);
      expect(result.current.status).toBe('presenting');

      let reloaded: Promise<void> = Promise.resolve();
      act(() => {
        reloaded = result.current.reload();
      });
      expect(result.current.status).toBe('loading');

      await act(async () => {
        flow.resolve({ session });
        await presented;
      });
      expect(result.current.status).toBe('loading');
      await expect(result.current.present()).rejects.toMatchObject({
        message: 'useFinancialConnectionsAccountsSheet is not ready.',
      });

      await act(async () => {
        loads[1]!.resolve({ clientSecret: 'fcsess_second' });
        await reloaded;
      });
      expect(result.current.status).toBe('ready');
      native.collectFinancialConnectionsAccounts.mockResolvedValueOnce({
        session,
      });
      await act(async () => {
        await result.current.present();
      });
      expect(native.collectFinancialConnectionsAccounts).toHaveBeenCalledTimes(
        2
      );
      expect(
        native.collectFinancialConnectionsAccounts
      ).toHaveBeenLastCalledWith('fcsess_second', {}, nativeClient(stripe));
    });

    it('keeps a reload error when the earlier present settles late', async () => {
      const loads = [deferred<Configuration>(), deferred<Configuration>()];
      let calls = 0;
      const stripe = client('pk_present_reload_error');
      const { result } = renderHook(() =>
        api.useFinancialConnectionsAccountsSheet({
          client: stripe,
          getConfiguration: () => loads[calls++]!.promise,
        })
      );
      await act(async () => {
        loads[0]!.resolve({ clientSecret: 'fcsess_first' });
      });

      const flow = pendingNative();
      const presented = startPresent(result.current.present);
      let reloaded: Promise<void> = Promise.resolve();
      act(() => {
        reloaded = result.current.reload();
      });
      await act(async () => {
        loads[1]!.reject(new FailedError('secret expired'));
        await reloaded;
      });
      expect(result.current.status).toBe('error');

      await act(async () => {
        flow.reject(new CanceledError('The flow has been canceled.'));
        await presented.catch(() => undefined);
      });
      await expect(presented).rejects.toBeInstanceOf(CanceledError);
      expect(result.current.status).toBe('error');
      expect(result.current.error).toMatchObject({ message: 'secret expired' });
    });

    it('does not reuse the old secret or client after a client change', async () => {
      const loads = [deferred<Configuration>(), deferred<Configuration>()];
      let calls = 0;
      const first = client('pk_client_first');
      const second = client('pk_client_second');
      const { result, rerender } = renderHook(
        (props: { client: StripeClient }) =>
          api.useFinancialConnectionsAccountsSheet({
            client: props.client,
            getConfiguration: () => loads[calls++]!.promise,
          }),
        { initialProps: { client: first } }
      );
      await act(async () => {
        loads[0]!.resolve({ clientSecret: 'fcsess_first' });
      });

      const flow = pendingNative();
      const presented = startPresent(result.current.present);
      rerender({ client: second });
      expect(result.current.status).toBe('loading');

      await act(async () => {
        flow.resolve({ session });
        await presented;
      });
      expect(result.current.status).toBe('loading');
      await expect(result.current.present()).rejects.toMatchObject({
        message: 'useFinancialConnectionsAccountsSheet is not ready.',
      });

      await act(async () => {
        loads[1]!.resolve({ clientSecret: 'fcsess_second' });
      });
      expect(result.current.status).toBe('ready');
      native.collectFinancialConnectionsAccounts.mockResolvedValueOnce({
        session,
      });
      await act(async () => {
        await result.current.present();
      });
      expect(
        native.collectFinancialConnectionsAccounts
      ).toHaveBeenLastCalledWith('fcsess_second', {}, nativeClient(second));
    });
  });
});

function canceledEnvelope() {
  return {
    error: { code: 'Canceled', message: 'The flow has been canceled.' },
  };
}
