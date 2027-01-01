import { TurboModuleRegistry } from 'react-native';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import {
  FailedError,
  createStripeClient,
  useStripeClient,
  type StripeClient,
} from '@stripe/react-native-core';
import { useCustomerSheet } from '../src';
import type { CreateCustomerSheetOptions } from '../src';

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

function emitter() {
  return () => ({ remove: jest.fn() });
}

const native = {
  initCustomerSheet: jest.fn(),
  presentCustomerSheet: jest.fn(),
  retrieveCustomerSheetPaymentOptionSelection: jest.fn(),
  customerSheetRequestCallback: jest.fn(),
  clientSecretProviderCustomerSessionClientSecretCallback: jest.fn(),
  onCustomerAdapterFetchPaymentMethodsCallback: emitter(),
  onCustomerAdapterAttachPaymentMethodCallback: emitter(),
  onCustomerAdapterDetachPaymentMethodCallback: emitter(),
  onCustomerAdapterSetSelectedPaymentOptionCallback: emitter(),
  onCustomerAdapterFetchSelectedPaymentOptionCallback: emitter(),
  onCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback: emitter(),
  onCustomerSessionProviderSetupIntentClientSecret: emitter(),
  onCustomerSessionProviderCustomerSessionClientSecret: emitter(),
};

const paymentOption = { label: 'Visa •••• 4242', image: 'img' };

function client(): StripeClient {
  return createStripeClient({ publishableKey: 'pk_test_customer_sheet_hook' });
}

const configuration: CreateCustomerSheetOptions = {
  customerId: 'cus_123',
  customerEphemeralKeySecret: 'ek_123',
};

beforeEach(() => {
  native.initCustomerSheet.mockReset();
  native.presentCustomerSheet.mockReset();
  native.retrieveCustomerSheetPaymentOptionSelection.mockReset();
  native.initCustomerSheet.mockResolvedValue({});
  native.presentCustomerSheet.mockResolvedValue({ paymentOption });
  native.retrieveCustomerSheetPaymentOptionSelection.mockResolvedValue({});
  contextClient.mockReturnValue(null);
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
  jest.restoreAllMocks();
});

describe('useCustomerSheet', () => {
  const stripe = client();
  const getConfiguration = async () => configuration;

  it('loads then becomes ready', async () => {
    const { result } = renderHook(() =>
      useCustomerSheet({
        client: stripe,
        getConfiguration,
      })
    );
    expect(result.current.status).toBe('loading');
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(native.initCustomerSheet).toHaveBeenCalledWith(
      expect.objectContaining({
        customerId: 'cus_123',
        customerEphemeralKeySecret: 'ek_123',
      }),
      {},
      expect.objectContaining({
        publishableKey: 'pk_test_customer_sheet_hook',
      }),
      true
    );
  });

  it('uses the provider client when client is omitted', async () => {
    const providerClient = client();
    contextClient.mockReturnValue(providerClient);
    const { result } = renderHook(() =>
      useCustomerSheet({
        getConfiguration: async () => configuration,
      })
    );
    await waitFor(() => expect(result.current.status).toBe('ready'));
  });

  it('reports idle when enabled is false', async () => {
    const { result } = renderHook(() =>
      useCustomerSheet({
        client: stripe,
        enabled: false,
        getConfiguration,
      })
    );
    expect(result.current.status).toBe('idle');
    expect(native.initCustomerSheet).not.toHaveBeenCalled();
    await expect(result.current.reload()).rejects.toBeInstanceOf(FailedError);
  });

  it('reports a missing client', async () => {
    const { result } = renderHook(() =>
      useCustomerSheet({
        getConfiguration: async () => configuration,
      })
    );
    expect(result.current.status).toBe('error');
    expect(result.current.error).toBeInstanceOf(FailedError);
  });

  it('reports a configuration failure', async () => {
    const failing = async () => {
      throw new Error('no secrets');
    };
    const { result } = renderHook(() =>
      useCustomerSheet({
        client: stripe,
        getConfiguration: failing,
      })
    );
    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(result.current.error?.message).toBe('no secrets');
  });

  it('presents and retrieves through the hook', async () => {
    const { result } = renderHook(() =>
      useCustomerSheet({
        client: stripe,
        getConfiguration,
      })
    );
    await waitFor(() => expect(result.current.status).toBe('ready'));
    let presented: unknown;
    await act(async () => {
      presented = await result.current.present();
    });
    expect(presented).toEqual({
      status: 'selected',
      paymentOption,
    });
    await expect(
      result.current.retrievePaymentOptionSelection()
    ).resolves.toEqual({ status: 'canceled' });
  });

  it('reloads the configuration', async () => {
    const reloadConfiguration = jest
      .fn()
      .mockResolvedValueOnce(configuration)
      .mockResolvedValueOnce({
        ...configuration,
        merchantDisplayName: 'Reloaded',
      });
    const { result } = renderHook(() =>
      useCustomerSheet({
        client: stripe,
        getConfiguration: reloadConfiguration,
      })
    );
    await waitFor(() => expect(result.current.status).toBe('ready'));
    let pending!: Promise<void>;
    act(() => {
      pending = result.current.reload();
    });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await pending;
    expect(reloadConfiguration).toHaveBeenCalledTimes(2);
    expect(native.initCustomerSheet).toHaveBeenCalledTimes(2);
  });

  it('does not let a late configuration replace a newer sheet', async () => {
    let resolveFirst!: (value: CreateCustomerSheetOptions) => void;
    const first = new Promise<CreateCustomerSheetOptions>((resolve) => {
      resolveFirst = resolve;
    });
    const delayedConfiguration = jest
      .fn()
      .mockImplementationOnce(() => first)
      .mockResolvedValue(configuration);
    const { result } = renderHook(() =>
      useCustomerSheet({
        client: stripe,
        getConfiguration: delayedConfiguration,
      })
    );
    let pending!: Promise<void>;
    act(() => {
      pending = result.current.reload();
    });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await pending;
    await act(async () => {
      resolveFirst(configuration);
      await Promise.resolve();
    });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await expect(result.current.present()).resolves.toMatchObject({
      status: 'selected',
    });
  });

  it('keeps presenting when a second present fails at once', async () => {
    let resolvePresent!: (value: unknown) => void;
    native.presentCustomerSheet.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolvePresent = resolve;
        })
    );
    const { result } = renderHook(() =>
      useCustomerSheet({
        client: stripe,
        getConfiguration,
      })
    );
    await waitFor(() => expect(result.current.status).toBe('ready'));
    let first!: Promise<unknown>;
    act(() => {
      first = result.current.present();
    });
    await waitFor(() => expect(result.current.status).toBe('presenting'));
    await expect(result.current.present()).resolves.toMatchObject({
      status: 'failed',
    });
    expect(result.current.status).toBe('presenting');
    await act(async () => {
      resolvePresent({ paymentOption });
      await first;
    });
    await waitFor(() => expect(result.current.status).toBe('ready'));
  });

  it('returns failed from present while not ready', async () => {
    const pending = () =>
      new Promise<CreateCustomerSheetOptions>(() => undefined);
    const { result } = renderHook(() =>
      useCustomerSheet({
        client: stripe,
        getConfiguration: pending,
      })
    );
    await expect(result.current.present()).resolves.toMatchObject({
      status: 'failed',
    });
    await expect(
      result.current.retrievePaymentOptionSelection()
    ).resolves.toMatchObject({
      status: 'failed',
      error: { message: 'Customer Sheet is not ready.' },
    });
  });
});
