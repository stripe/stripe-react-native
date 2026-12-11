import { DeviceEventEmitter, TurboModuleRegistry } from 'react-native';
import { act, renderHook } from '@testing-library/react-native';
import {
  FailedError,
  createStripeClient,
  resolveClientArgs,
  useStripeClient,
  type StripeClient,
} from '@stripe/react-native-core';
import { useCustomerSheet } from '../src';
import type {
  CreateCustomerSheetOptions,
  CustomerSheetController,
} from '../src';
import * as customerSheetModule from '../src/customerSheet';

jest.mock('@stripe/react-native-core', () => {
  const actual = jest.requireActual('@stripe/react-native-core');
  return {
    ...actual,
    useStripeClient: jest.fn(() => null),
  };
});

const contextClient = useStripeClient as jest.MockedFunction<
  typeof useStripeClient
>;
const getEnforcing = TurboModuleRegistry.getEnforcing.bind(TurboModuleRegistry);

const native = {
  initCustomerSheet: jest.fn(),
  presentCustomerSheet: jest.fn(),
  retrieveCustomerSheetPaymentOptionSelection: jest.fn(),
  customerAdapterFetchPaymentMethodsCallback: jest.fn(async () => undefined),
  customerAdapterAttachPaymentMethodCallback: jest.fn(),
  customerAdapterDetachPaymentMethodCallback: jest.fn(),
  customerAdapterSetSelectedPaymentOptionCallback: jest.fn(),
  customerAdapterFetchSelectedPaymentOptionCallback: jest.fn(),
  customerAdapterSetupIntentClientSecretForCustomerAttachCallback: jest.fn(),
  clientSecretProviderSetupIntentClientSecretCallback: jest.fn(),
  clientSecretProviderCustomerSessionClientSecretCallback: jest.fn(),
  addListener: jest.fn(),
  removeListeners: jest.fn(),
};

const ready: CreateCustomerSheetOptions = {
  customerId: 'cus_123',
  customerEphemeralKeySecret: 'ek_test',
  merchantDisplayName: 'Example Ltd.',
  returnURL: 'myapp://stripe-redirect',
};

const paymentOption = { label: 'Visa', image: 'img' };

function client(publishableKey: string): StripeClient {
  return createStripeClient({ publishableKey });
}

async function flush(): Promise<void> {
  for (let step = 0; step < 8; step += 1) {
    await Promise.resolve();
  }
}

beforeEach(() => {
  contextClient.mockReset();
  contextClient.mockReturnValue(null);
  Object.values(native).forEach((method) => method.mockReset());
  native.initCustomerSheet.mockResolvedValue({});
  native.presentCustomerSheet.mockResolvedValue({});
  native.retrieveCustomerSheetPaymentOptionSelection.mockResolvedValue({});
  native.customerAdapterFetchPaymentMethodsCallback.mockResolvedValue(
    undefined
  );
  jest.spyOn(TurboModuleRegistry, 'getEnforcing').mockImplementation(((
    name: string
  ) => {
    if (name === 'StripePayments') {
      return native;
    }
    return getEnforcing(name);
  }) as typeof TurboModuleRegistry.getEnforcing);
});

afterEach(() => {
  DeviceEventEmitter.removeAllListeners(
    'onCustomerAdapterFetchPaymentMethodsCallback'
  );
  jest.restoreAllMocks();
});

describe('useCustomerSheet', () => {
  it('stays idle during render while disabled', async () => {
    const stripe = client('pk_context');
    contextClient.mockReturnValue(stripe);
    const seen: string[] = [];
    const getConfiguration = jest.fn(async () => ready);
    const { result, rerender } = renderHook(
      (props: { enabled: boolean }) => {
        const sheet = useCustomerSheet({
          enabled: props.enabled,
          getConfiguration,
        });
        seen.push(sheet.status);
        return sheet;
      },
      { initialProps: { enabled: false } }
    );
    expect(seen[0]).toBe('idle');
    expect(result.current.status).toBe('idle');
    expect(result.current.error).toBeNull();
    expect(result.current.controller).toBeNull();
    expect(getConfiguration).not.toHaveBeenCalled();
    await expect(result.current.present()).rejects.toMatchObject({
      code: 'Failed',
      message: 'Customer Sheet is disabled.',
    });
    await expect(
      result.current.retrievePaymentOptionSelection()
    ).rejects.toMatchObject({
      message: 'Customer Sheet is disabled.',
    });
    await expect(result.current.reload()).rejects.toMatchObject({
      message: 'Customer Sheet is disabled.',
    });
    expect(result.current.status).toBe('idle');
    expect(native.initCustomerSheet).not.toHaveBeenCalled();

    rerender({ enabled: true });
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    expect(native.initCustomerSheet).toHaveBeenCalledWith(
      expect.any(Object),
      expect.any(Object),
      resolveClientArgs(stripe)
    );
    expect(getConfiguration).toHaveBeenCalledTimes(1);
  });

  it('prefers the client passed to the hook', async () => {
    const outer = client('pk_outer');
    const inner = client('pk_inner');
    contextClient.mockReturnValue(outer);
    const { result } = renderHook(() =>
      useCustomerSheet({
        client: inner,
        getConfiguration: async () => ready,
      })
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(native.initCustomerSheet).toHaveBeenCalledWith(
      expect.any(Object),
      expect.any(Object),
      resolveClientArgs(inner)
    );
    expect(result.current.status).toBe('ready');
    expect(result.current.error).toBeNull();
    expect(result.current.controller?.status).toBe('ready');
  });

  it('reports a load failure and a missing client', async () => {
    const stripe = client('pk_load_error');
    const { result } = renderHook(() =>
      useCustomerSheet({
        client: stripe,
        getConfiguration: async () => {
          throw new FailedError('customer secret expired');
        },
      })
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('error');
    expect(result.current.error).toBeInstanceOf(FailedError);
    expect(result.current.error?.message).toBe('customer secret expired');
    await expect(result.current.present()).rejects.toMatchObject({
      message: 'Customer Sheet is not ready.',
    });

    const missing = renderHook(() =>
      useCustomerSheet({ getConfiguration: async () => ready })
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(missing.result.current.status).toBe('error');
    expect(missing.result.current.error).toMatchObject({
      message:
        'useCustomerSheet requires a StripeClient. Pass { client } or mount StripeClientProvider.',
    });

    const wrapped = renderHook(() =>
      useCustomerSheet({
        client: stripe,
        getConfiguration: async () => {
          throw 'nope';
        },
      })
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(wrapped.result.current.error).toMatchObject({
      code: 'Failed',
      message: 'The operation failed',
    });
  });

  it('resolves selected, canceled, and failed, and retrieves without presenting', async () => {
    const stripe = client('pk_present');
    let release: (value: object) => void = () => undefined;
    native.presentCustomerSheet.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = resolve;
        })
    );
    const { result } = renderHook(() =>
      useCustomerSheet({
        client: stripe,
        getConfiguration: async () => ready,
      })
    );
    await act(async () => {
      await Promise.resolve();
    });
    let presented: Promise<unknown> = Promise.resolve();
    act(() => {
      presented = result.current.present({
        timeout: 15,
        iosPresentationStyle: 'formSheet',
        iosAnimationStyle: 'dissolve',
      });
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('presenting');
    await expect(result.current.present()).rejects.toMatchObject({
      message: 'Customer Sheet is not ready.',
    });
    await expect(
      result.current.retrievePaymentOptionSelection()
    ).rejects.toMatchObject({
      message: 'Customer Sheet is not ready.',
    });
    await act(async () => {
      release({ paymentOption, paymentMethod: { id: 'pm_123' } });
      await presented;
    });
    expect(result.current.status).toBe('ready');
    await expect(presented).resolves.toEqual({
      status: 'selected',
      paymentOption,
      paymentMethod: { id: 'pm_123' },
    });
    expect(native.presentCustomerSheet).toHaveBeenCalledWith({
      timeout: 15,
      presentationStyle: 'formSheet',
      animationStyle: 'dissolve',
    });

    native.presentCustomerSheet.mockResolvedValueOnce({
      error: { code: 'Canceled', message: 'The payment has been canceled' },
    });
    await act(async () => {
      await expect(result.current.present()).resolves.toEqual({
        status: 'canceled',
      });
    });
    expect(result.current.status).toBe('ready');

    native.presentCustomerSheet.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'Card declined' },
    });
    await act(async () => {
      await expect(result.current.present()).resolves.toEqual({
        status: 'failed',
        error: expect.objectContaining({
          code: 'Failed',
          message: 'Card declined',
        }),
      });
    });
    expect(result.current.status).toBe('ready');
    expect(result.current.error).toBeNull();

    native.retrieveCustomerSheetPaymentOptionSelection.mockResolvedValueOnce({
      paymentOption,
    });
    await act(async () => {
      await expect(
        result.current.retrievePaymentOptionSelection()
      ).resolves.toEqual({
        status: 'selected',
        paymentOption,
      });
    });
    expect(native.presentCustomerSheet).toHaveBeenCalledTimes(3);

    native.presentCustomerSheet.mockRejectedValueOnce(
      new Error('sheet closed')
    );
    await act(async () => {
      await expect(result.current.present()).rejects.toMatchObject({
        message: 'sheet closed',
      });
    });
    expect(result.current.status).toBe('error');
    expect(result.current.error?.message).toBe('sheet closed');
  });

  it('reloads configuration and drops the previous sheet listeners', async () => {
    const stripe = client('pk_reload');
    const firstFetch = jest.fn(async () => [{ id: 'pm_first' }]);
    const secondFetch = jest.fn(async () => [{ id: 'pm_second' }]);
    const configs = [
      {
        ...ready,
        customerAdapter: { fetchPaymentMethods: firstFetch },
      },
      {
        ...ready,
        merchantDisplayName: 'Next Ltd.',
        customerAdapter: { fetchPaymentMethods: secondFetch },
      },
    ];
    const getConfiguration = jest.fn(async () => {
      const next = configs.shift();
      if (next == null) {
        throw new Error('no configuration');
      }
      return next;
    });
    const { result, rerender } = renderHook(
      (props: {
        getConfiguration: () => Promise<CreateCustomerSheetOptions>;
      }) =>
        useCustomerSheet({
          client: stripe,
          getConfiguration: props.getConfiguration,
        }),
      { initialProps: { getConfiguration } }
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    DeviceEventEmitter.emit('onCustomerAdapterFetchPaymentMethodsCallback');
    await act(async () => {
      await flush();
    });
    expect(firstFetch).toHaveBeenCalledTimes(1);

    const rebound = jest.fn(() => getConfiguration());
    rerender({ getConfiguration: rebound });
    await act(async () => {
      await Promise.resolve();
    });
    expect(rebound).not.toHaveBeenCalled();
    expect(getConfiguration).toHaveBeenCalledTimes(1);

    let reloaded: Promise<void> = Promise.resolve();
    await act(async () => {
      reloaded = result.current.reload();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await flush();
    });
    await reloaded;
    expect(rebound).toHaveBeenCalledTimes(1);
    expect(getConfiguration).toHaveBeenCalledTimes(2);
    expect(result.current.status).toBe('ready');
    expect(native.initCustomerSheet).toHaveBeenLastCalledWith(
      expect.objectContaining({ merchantDisplayName: 'Next Ltd.' }),
      expect.objectContaining({ fetchPaymentMethods: true }),
      expect.any(Object)
    );
    DeviceEventEmitter.emit('onCustomerAdapterFetchPaymentMethodsCallback');
    await act(async () => {
      await flush();
    });
    expect(firstFetch).toHaveBeenCalledTimes(1);
    expect(secondFetch).toHaveBeenCalledTimes(1);
    expect(
      native.customerAdapterFetchPaymentMethodsCallback
    ).toHaveBeenLastCalledWith([{ id: 'pm_second' }]);
  });

  it('destroys the sheet on unmount and when configuration resolves late', async () => {
    const stripe = client('pk_unmount');
    const fetchPaymentMethods = jest.fn(async () => [{ id: 'pm_late' }]);
    const mounted = renderHook(() =>
      useCustomerSheet({
        client: stripe,
        getConfiguration: async () => ({
          ...ready,
          customerAdapter: { fetchPaymentMethods },
        }),
      })
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(mounted.result.current.status).toBe('ready');
    mounted.unmount();
    DeviceEventEmitter.emit('onCustomerAdapterFetchPaymentMethodsCallback');
    await act(async () => {
      await flush();
    });
    expect(fetchPaymentMethods).not.toHaveBeenCalled();

    let resolveConfiguration: (
      value: CreateCustomerSheetOptions
    ) => void = () => undefined;
    const lateFetch = jest.fn(async () => [{ id: 'pm_later' }]);
    const late = renderHook(() =>
      useCustomerSheet({
        client: stripe,
        getConfiguration: () =>
          new Promise((resolve) => {
            resolveConfiguration = resolve;
          }),
      })
    );
    late.unmount();
    await act(async () => {
      resolveConfiguration({
        ...ready,
        customerAdapter: { fetchPaymentMethods: lateFetch },
      });
      await Promise.resolve();
      await Promise.resolve();
      await flush();
    });
    DeviceEventEmitter.emit('onCustomerAdapterFetchPaymentMethodsCallback');
    await act(async () => {
      await flush();
    });
    expect(lateFetch).not.toHaveBeenCalled();
    expect(native.initCustomerSheet).toHaveBeenCalledTimes(2);
  });

  it('drops a superseded load and destroys a sheet whose close throws', async () => {
    const stripe = client('pk_stale_load');
    const originalCreate = customerSheetModule.createCustomerSheet;
    const created: CustomerSheetController[] = [];
    jest
      .spyOn(customerSheetModule, 'createCustomerSheet')
      .mockImplementation(async (stripeClient, options) => {
        const controller = await originalCreate(stripeClient, options);
        created.push(controller);
        if (created.length === 1) {
          jest
            .spyOn(controller, 'destroy')
            .mockRejectedValueOnce(new Error('destroy failed'));
        }
        return controller;
      });

    const resolvers: Array<(value: CreateCustomerSheetOptions) => void> = [];
    const staleFetch = jest.fn(async () => [{ id: 'pm_stale' }]);
    const { result } = renderHook(() =>
      useCustomerSheet({
        client: stripe,
        getConfiguration: () =>
          new Promise((resolve) => {
            resolvers.push(resolve);
          }),
      })
    );
    expect(resolvers).toHaveLength(1);

    let settled = false;
    let reloaded: Promise<void> = Promise.resolve();
    act(() => {
      reloaded = result.current.reload().then(() => {
        settled = true;
      });
    });
    expect(resolvers).toHaveLength(2);

    await act(async () => {
      resolvers[0]?.({
        ...ready,
        customerAdapter: { fetchPaymentMethods: staleFetch },
      });
      await flush();
    });
    expect(settled).toBe(false);
    expect(result.current.status).toBe('loading');
    expect(result.current.error).toBeNull();
    expect(result.current.controller).toBeNull();
    expect(created[0]?.destroy).toHaveBeenCalledTimes(2);
    expect(created[0]?.status).toBe('destroyed');
    DeviceEventEmitter.emit('onCustomerAdapterFetchPaymentMethodsCallback');
    await act(async () => {
      await flush();
    });
    expect(staleFetch).not.toHaveBeenCalled();

    await act(async () => {
      resolvers[1]?.(ready);
      await flush();
      await reloaded;
    });
    expect(settled).toBe(true);
    expect(result.current.status).toBe('ready');
    expect(result.current.error).toBeNull();
    expect(created[1]?.status).toBe('ready');
    expect(created[0]?.status).toBe('destroyed');
  });

  it('records every render across ready, disabled, enabled, and a client swap', async () => {
    const stripe = client('pk_render_a');
    const next = client('pk_render_b');
    const frames: Array<{
      status: string;
      stripe: StripeClient;
      controller: CustomerSheetController | null;
      live: boolean;
      nativeClient: unknown;
    }> = [];
    const { result, rerender } = renderHook(
      (props: { enabled: boolean; stripe: StripeClient }) => {
        const sheet = useCustomerSheet({
          client: props.stripe,
          enabled: props.enabled,
          getConfiguration: async () => ready,
        });
        frames.push({
          status: sheet.status,
          stripe: props.stripe,
          controller: sheet.controller,
          live:
            sheet.controller != null && sheet.controller.status !== 'destroyed',
          nativeClient:
            native.initCustomerSheet.mock.calls[
              native.initCustomerSheet.mock.calls.length - 1
            ]?.[2],
        });
        return sheet;
      },
      { initialProps: { enabled: true, stripe } }
    );
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    const present = result.current.present;
    rerender({ enabled: false, stripe });
    expect(result.current.status).toBe('idle');
    expect(result.current.controller).toBeNull();
    rerender({ enabled: true, stripe });
    expect(result.current.status).not.toBe('ready');
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    const beforeSwap = frames.length;
    rerender({ enabled: true, stripe: next });
    expect(frames[beforeSwap]?.status).not.toBe('ready');
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    expect(result.current.present).toBe(present);
    for (const frame of frames) {
      if (frame.status !== 'ready') {
        continue;
      }
      expect(frame.live).toBe(true);
      expect(frame.nativeClient).toEqual(resolveClientArgs(frame.stripe));
    }
  });

  it('does not mark the reloaded sheet ready when present settles late', async () => {
    const stripe = client('pk_late_present');
    let resolveReload: (value: CreateCustomerSheetOptions) => void = () =>
      undefined;
    const getConfiguration = jest.fn();
    getConfiguration.mockImplementationOnce(async () => ready);
    getConfiguration.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveReload = resolve;
        })
    );
    const { result } = renderHook(() =>
      useCustomerSheet({ client: stripe, getConfiguration })
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');

    let releasePresent: (value: object) => void = () => undefined;
    native.presentCustomerSheet.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releasePresent = resolve;
        })
    );
    let presented: Promise<unknown> = Promise.resolve();
    act(() => {
      presented = result.current.present();
    });
    expect(result.current.status).toBe('presenting');
    act(() => {
      void result.current.reload();
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('loading');
    expect(result.current.controller).toBeNull();

    await act(async () => {
      releasePresent({ paymentOption, paymentMethod: { id: 'pm_late' } });
      await presented;
    });
    await expect(presented).resolves.toEqual({
      status: 'selected',
      paymentOption,
      paymentMethod: { id: 'pm_late' },
    });
    expect(result.current.status).toBe('loading');
    expect(result.current.controller).toBeNull();

    await act(async () => {
      resolveReload(ready);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    expect(result.current.controller).not.toBeNull();
  });

  it('does not record a present failure that settles after reload', async () => {
    const stripe = client('pk_late_present_error');
    let resolveReload: (value: CreateCustomerSheetOptions) => void = () =>
      undefined;
    const getConfiguration = jest.fn();
    getConfiguration.mockImplementationOnce(async () => ready);
    getConfiguration.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveReload = resolve;
        })
    );
    const { result } = renderHook(() =>
      useCustomerSheet({ client: stripe, getConfiguration })
    );
    await act(async () => {
      await Promise.resolve();
    });
    let rejectPresent: (reason: Error) => void = () => undefined;
    native.presentCustomerSheet.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectPresent = reject;
        })
    );
    let presented: Promise<unknown> = Promise.resolve();
    act(() => {
      presented = result.current.present();
    });
    act(() => {
      void result.current.reload();
    });
    await act(async () => {
      await Promise.resolve();
    });
    await act(async () => {
      rejectPresent(new Error('late failure'));
      await expect(presented).rejects.toThrow('late failure');
    });
    expect(result.current.status).toBe('loading');
    expect(result.current.error).toBeNull();
    await act(async () => {
      resolveReload(ready);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    expect(result.current.error).toBeNull();
  });
});
