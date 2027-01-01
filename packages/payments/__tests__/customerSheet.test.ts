import { TurboModuleRegistry } from 'react-native';
import {
  FailedError,
  StripeWebUnsupportedError,
  createStripeClient,
  resolveClientArgs,
  type StripeClient,
} from '@stripe/react-native-core';
import { createCustomerSheet } from '../src';
import type {
  ClientSecretProvider,
  CreateCustomerSheetOptions,
  CustomerAdapter,
} from '../src';
const getEnforcing = TurboModuleRegistry.getEnforcing.bind(TurboModuleRegistry);

const listeners = new Map<
  string,
  (event: Record<string, unknown>) => unknown
>();

function emitter(name: string) {
  return (handler: (event: Record<string, unknown>) => unknown) => {
    listeners.set(name, handler);
    return {
      remove: () => {
        listeners.delete(name);
      },
    };
  };
}

const native = {
  initCustomerSheet: jest.fn(),
  presentCustomerSheet: jest.fn(),
  retrieveCustomerSheetPaymentOptionSelection: jest.fn(),
  customerSheetRequestCallback: jest.fn(),
  clientSecretProviderCustomerSessionClientSecretCallback: jest.fn(),
  onCustomerAdapterFetchPaymentMethodsCallback: emitter(
    'onCustomerAdapterFetchPaymentMethodsCallback'
  ),
  onCustomerAdapterAttachPaymentMethodCallback: emitter(
    'onCustomerAdapterAttachPaymentMethodCallback'
  ),
  onCustomerAdapterDetachPaymentMethodCallback: emitter(
    'onCustomerAdapterDetachPaymentMethodCallback'
  ),
  onCustomerAdapterSetSelectedPaymentOptionCallback: emitter(
    'onCustomerAdapterSetSelectedPaymentOptionCallback'
  ),
  onCustomerAdapterFetchSelectedPaymentOptionCallback: emitter(
    'onCustomerAdapterFetchSelectedPaymentOptionCallback'
  ),
  onCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback: emitter(
    'onCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback'
  ),
  onCustomerSessionProviderSetupIntentClientSecret: emitter(
    'onCustomerSessionProviderSetupIntentClientSecret'
  ),
  onCustomerSessionProviderCustomerSessionClientSecret: emitter(
    'onCustomerSessionProviderCustomerSessionClientSecret'
  ),
};

const paymentOption = { label: 'Visa •••• 4242', image: 'img' };
const paymentMethod = { id: 'pm_123' };

function client(publishableKey = 'pk_test_customer_sheet'): StripeClient {
  return createStripeClient({ publishableKey });
}

const legacy: CreateCustomerSheetOptions = {
  customerId: 'cus_123',
  customerEphemeralKeySecret: 'ek_123',
  merchantDisplayName: 'Example',
};

beforeEach(() => {
  native.initCustomerSheet.mockReset();
  native.presentCustomerSheet.mockReset();
  native.retrieveCustomerSheetPaymentOptionSelection.mockReset();
  native.customerSheetRequestCallback.mockReset();
  native.clientSecretProviderCustomerSessionClientSecretCallback.mockReset();
  native.initCustomerSheet.mockResolvedValue({});
  native.presentCustomerSheet.mockResolvedValue({
    paymentOption,
    paymentMethod,
  });
  native.retrieveCustomerSheetPaymentOptionSelection.mockResolvedValue({
    paymentOption,
    paymentMethod,
  });
  native.customerSheetRequestCallback.mockResolvedValue(undefined);
  native.clientSecretProviderCustomerSessionClientSecretCallback.mockResolvedValue(
    undefined
  );
  listeners.clear();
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

describe('createCustomerSheet', () => {
  it('initializes native Customer Sheet with the call client', async () => {
    const stripe = client();
    await createCustomerSheet(stripe, legacy);
    expect(native.initCustomerSheet).toHaveBeenCalledWith(
      expect.objectContaining({
        customerId: 'cus_123',
        customerEphemeralKeySecret: 'ek_123',
        merchantDisplayName: 'Example',
      }),
      {},
      resolveClientArgs(stripe),
      true
    );
    expect(native.initCustomerSheet.mock.calls[0]).toHaveLength(4);
  });

  it('throws when the client is missing and does not call native', async () => {
    await expect(
      createCustomerSheet(null as unknown as StripeClient, legacy)
    ).rejects.toBeInstanceOf(FailedError);
    expect(native.initCustomerSheet).not.toHaveBeenCalled();
  });

  it('throws when native init returns an error', async () => {
    native.initCustomerSheet.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'bad config' },
    });
    await expect(createCustomerSheet(client(), legacy)).rejects.toMatchObject({
      message: 'bad config',
    });
  });

  it('keeps the previous controller when a later create fails', async () => {
    const firstFetch = jest.fn(async () => []);
    const secondFetch = jest.fn(async () => []);
    const first = await createCustomerSheet(client(), {
      ...legacy,
      customerAdapter: { fetchPaymentMethods: firstFetch },
    });
    native.initCustomerSheet.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'bad config' },
    });
    await expect(
      createCustomerSheet(client(), {
        ...legacy,
        customerAdapter: { fetchPaymentMethods: secondFetch },
      })
    ).rejects.toMatchObject({
      message: 'bad config',
    });
    expect(first.status).toBe('ready');
    await listeners.get('onCustomerAdapterFetchPaymentMethodsCallback')!({
      requestId: 'req_keep',
    });
    expect(firstFetch).toHaveBeenCalledTimes(1);
    expect(secondFetch).not.toHaveBeenCalled();
    await expect(first.present()).resolves.toMatchObject({
      status: 'selected',
    });
  });

  it('maps a selected present result', async () => {
    const sheet = await createCustomerSheet(client(), legacy);
    await expect(sheet.present()).resolves.toEqual({
      status: 'selected',
      paymentOption,
      paymentMethod,
    });
    expect(sheet.status).toBe('ready');
  });

  it('maps a canceled present result', async () => {
    native.presentCustomerSheet.mockResolvedValueOnce({
      error: { code: 'Canceled' },
      paymentOption,
    });
    const sheet = await createCustomerSheet(client(), legacy);
    await expect(sheet.present()).resolves.toEqual({ status: 'canceled' });
  });

  it('maps a failed present result', async () => {
    native.presentCustomerSheet.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'no sheet' },
    });
    const sheet = await createCustomerSheet(client(), legacy);
    await expect(sheet.present()).resolves.toMatchObject({
      status: 'failed',
      error: { message: 'no sheet' },
    });
  });

  it('maps present options onto the native names', async () => {
    const sheet = await createCustomerSheet(client(), legacy);
    await sheet.present({
      timeout: 1000,
      iosPresentationStyle: 'formSheet',
      iosAnimationStyle: 'slide',
    });
    expect(native.presentCustomerSheet).toHaveBeenCalledWith({
      timeout: 1000,
      presentationStyle: 'formSheet',
      animationStyle: 'slide',
    });
  });

  it('returns selected from retrievePaymentOptionSelection without presenting', async () => {
    const sheet = await createCustomerSheet(client(), legacy);
    await expect(sheet.retrievePaymentOptionSelection()).resolves.toEqual({
      status: 'selected',
      paymentOption,
      paymentMethod,
    });
    expect(native.presentCustomerSheet).not.toHaveBeenCalled();
  });

  it('returns canceled from retrievePaymentOptionSelection when nothing is saved', async () => {
    native.retrieveCustomerSheetPaymentOptionSelection.mockResolvedValueOnce(
      {}
    );
    const sheet = await createCustomerSheet(client(), legacy);
    await expect(sheet.retrievePaymentOptionSelection()).resolves.toEqual({
      status: 'canceled',
    });
  });

  it('keeps only the later of two overlapping creates live', async () => {
    let resolveFirst!: (value: unknown) => void;
    let resolveSecond!: (value: unknown) => void;
    native.initCustomerSheet
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirst = resolve;
          })
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveSecond = resolve;
          })
      );
    const firstPromise = createCustomerSheet(client(), legacy);
    const secondPromise = createCustomerSheet(client(), legacy);
    resolveFirst({});
    const first = await firstPromise;
    resolveSecond({});
    const second = await secondPromise;
    expect(first.status).toBe('destroyed');
    expect(second.status).toBe('ready');
    await expect(first.present()).resolves.toMatchObject({ status: 'failed' });
  });

  it('returns failed from present and retrieve after destroy', async () => {
    const sheet = await createCustomerSheet(client(), legacy);
    await sheet.destroy();
    expect(sheet.status).toBe('destroyed');
    await expect(sheet.present()).resolves.toMatchObject({
      status: 'failed',
    });
    await expect(sheet.retrievePaymentOptionSelection()).resolves.toMatchObject(
      {
        status: 'failed',
      }
    );
    expect(native.presentCustomerSheet).not.toHaveBeenCalled();
  });

  it('keeps adapter listeners until an open presentation finishes', async () => {
    let resolvePresent!: (value: unknown) => void;
    native.presentCustomerSheet.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolvePresent = resolve;
        })
    );
    const adapter: CustomerAdapter = {
      fetchPaymentMethods: jest.fn(async () => [{ id: 'pm_1' }]),
    };
    const sheet = await createCustomerSheet(client(), {
      ...legacy,
      customerAdapter: adapter,
    });
    const presentPromise = sheet.present();
    await sheet.destroy();
    expect(sheet.status).toBe('destroyed');
    expect(
      listeners.get('onCustomerAdapterFetchPaymentMethodsCallback')
    ).toBeDefined();
    await sheet.destroy();
    expect(
      listeners.get('onCustomerAdapterFetchPaymentMethodsCallback')
    ).toBeDefined();
    await createCustomerSheet(client(), legacy);
    expect(
      listeners.get('onCustomerAdapterFetchPaymentMethodsCallback')
    ).toBeUndefined();
    resolvePresent({ error: { code: 'Canceled' } });
    await presentPromise;
  });

  it('marks the previous controller destroyed when another is created', async () => {
    const first = await createCustomerSheet(client(), legacy);
    const second = await createCustomerSheet(client(), legacy);
    expect(first.status).toBe('destroyed');
    await expect(first.present()).resolves.toMatchObject({ status: 'failed' });
    await expect(second.present()).resolves.toMatchObject({
      status: 'selected',
    });
  });

  it('answers adapter requests with the request id', async () => {
    const adapter: CustomerAdapter = {
      fetchPaymentMethods: jest.fn(async () => [{ id: 'pm_1' }]),
    };
    await createCustomerSheet(client(), {
      ...legacy,
      customerAdapter: adapter,
    });
    expect(native.initCustomerSheet).toHaveBeenCalledWith(
      expect.not.objectContaining({ customerAdapter: adapter }),
      expect.objectContaining({ fetchPaymentMethods: true }),
      expect.objectContaining({ publishableKey: 'pk_test_customer_sheet' }),
      true
    );
    const handler = listeners.get(
      'onCustomerAdapterFetchPaymentMethodsCallback'
    );
    expect(handler).toBeDefined();
    await handler!({ requestId: 'req_a' });
    expect(native.customerSheetRequestCallback).toHaveBeenCalledWith({
      requestId: 'req_a',
      paymentMethods: [{ id: 'pm_1' }],
    });
  });

  it('answers a Customer Session provider with the request id', async () => {
    const provider: ClientSecretProvider = {
      provideSetupIntentClientSecret: jest.fn(async () => 'seti_secret'),
      provideCustomerSessionClientSecret: jest.fn(async () => ({
        customerId: 'cus_123',
        clientSecret: 'cuss_secret',
      })),
    };
    await createCustomerSheet(client(), {
      intentConfiguration: { paymentMethodTypes: ['card'] },
      clientSecretProvider: provider,
    });
    await listeners.get('onCustomerSessionProviderSetupIntentClientSecret')!({
      requestId: 'req_setup',
    });
    expect(native.customerSheetRequestCallback).toHaveBeenCalledWith({
      requestId: 'req_setup',
      clientSecret: 'seti_secret',
    });
    await listeners.get(
      'onCustomerSessionProviderCustomerSessionClientSecret'
    )!({ requestId: 'req_session' });
    expect(
      native.clientSecretProviderCustomerSessionClientSecretCallback
    ).toHaveBeenCalledWith({
      requestId: 'req_session',
      customerId: 'cus_123',
      clientSecret: 'cuss_secret',
    });
  });

  it('throws when native init rejects and attaches no adapter listeners', async () => {
    native.initCustomerSheet.mockRejectedValueOnce(
      Object.assign(new Error('init failed'), { code: 'Failed' })
    );
    const adapter: CustomerAdapter = {
      fetchPaymentMethods: jest.fn(async () => []),
    };
    await expect(
      createCustomerSheet(client(), { ...legacy, customerAdapter: adapter })
    ).rejects.toMatchObject({ message: 'init failed' });
    expect(
      listeners.get('onCustomerAdapterFetchPaymentMethodsCallback')
    ).toBeUndefined();
  });

  it('returns failed when present or retrieve rejects', async () => {
    const sheet = await createCustomerSheet(client(), legacy);
    native.presentCustomerSheet.mockRejectedValueOnce(
      Object.assign(new Error('present failed'), { code: 'Failed' })
    );
    await expect(sheet.present()).resolves.toMatchObject({
      status: 'failed',
      error: { message: 'present failed' },
    });
    native.retrieveCustomerSheetPaymentOptionSelection.mockRejectedValueOnce(
      Object.assign(new Error('retrieve failed'), { code: 'Failed' })
    );
    await expect(sheet.retrievePaymentOptionSelection()).resolves.toMatchObject(
      {
        status: 'failed',
        error: { message: 'retrieve failed' },
      }
    );
  });

  it('maps a web-unsupported present rejection to a failed result', async () => {
    const sheet = await createCustomerSheet(client(), legacy);
    native.presentCustomerSheet.mockRejectedValueOnce(
      new StripeWebUnsupportedError('presentCustomerSheet')
    );
    await expect(sheet.present()).resolves.toMatchObject({
      status: 'failed',
      error: {
        name: 'FailedError',
        message:
          '@stripe/react-native-core: presentCustomerSheet is not supported on web. The Stripe React Native SDK supports iOS and Android only.',
      },
    });
  });

  it('removes adapter listeners when a presentation finishes after destroy', async () => {
    let resolvePresent!: (value: unknown) => void;
    native.presentCustomerSheet.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolvePresent = resolve;
        })
    );
    const adapter: CustomerAdapter = {
      fetchPaymentMethods: jest.fn(async () => [{ id: 'pm_1' }]),
    };
    const sheet = await createCustomerSheet(client(), {
      ...legacy,
      customerAdapter: adapter,
    });
    const presentPromise = sheet.present();
    await sheet.destroy();
    expect(
      listeners.get('onCustomerAdapterFetchPaymentMethodsCallback')
    ).toBeDefined();
    resolvePresent({ error: { code: 'Canceled' } });
    await presentPromise;
    expect(
      listeners.get('onCustomerAdapterFetchPaymentMethodsCallback')
    ).toBeUndefined();
    expect(sheet.status).toBe('destroyed');
  });

  it('answers the remaining adapter requests and reports adapter failures', async () => {
    const adapter: CustomerAdapter = {
      fetchPaymentMethods: jest.fn(async () => {
        throw new Error('fetch failed');
      }),
      attachPaymentMethod: jest.fn(async (id: string) => ({ id })),
      detachPaymentMethod: jest.fn(async (id: string) => ({ id })),
      setSelectedPaymentOption: jest.fn(async () => undefined),
      fetchSelectedPaymentOption: jest.fn(async () => 'pm_1'),
      setupIntentClientSecretForCustomerAttach: jest.fn(
        async () => 'seti_secret'
      ),
    };
    await createCustomerSheet(client(), {
      ...legacy,
      customerAdapter: adapter,
    });
    await listeners.get('onCustomerAdapterFetchPaymentMethodsCallback')!({
      requestId: 'req_fetch',
    });
    expect(native.customerSheetRequestCallback).toHaveBeenCalledWith({
      requestId: 'req_fetch',
      error: 'fetch failed',
    });
    await listeners.get('onCustomerAdapterAttachPaymentMethodCallback')!({
      requestId: 'req_attach',
      paymentMethodId: 'pm_attach',
    });
    expect(native.customerSheetRequestCallback).toHaveBeenCalledWith({
      requestId: 'req_attach',
      paymentMethod: { id: 'pm_attach' },
    });
    await listeners.get('onCustomerAdapterDetachPaymentMethodCallback')!({
      requestId: 'req_detach',
      paymentMethodId: 'pm_detach',
    });
    expect(native.customerSheetRequestCallback).toHaveBeenCalledWith({
      requestId: 'req_detach',
      paymentMethod: { id: 'pm_detach' },
    });
    await listeners.get('onCustomerAdapterSetSelectedPaymentOptionCallback')!({
      requestId: 'req_select',
      paymentOption: null,
    });
    expect(adapter.setSelectedPaymentOption).toHaveBeenCalledWith(null);
    expect(native.customerSheetRequestCallback).toHaveBeenCalledWith({
      requestId: 'req_select',
    });
    await listeners.get('onCustomerAdapterFetchSelectedPaymentOptionCallback')!(
      { requestId: 'req_selected' }
    );
    expect(native.customerSheetRequestCallback).toHaveBeenCalledWith({
      requestId: 'req_selected',
      paymentOption: 'pm_1',
    });
    await listeners.get(
      'onCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback'
    )!({ requestId: 'req_setup' });
    expect(native.customerSheetRequestCallback).toHaveBeenCalledWith({
      requestId: 'req_setup',
      clientSecret: 'seti_secret',
    });
  });

  it('reports a missing adapter method and a non-Error adapter throw', async () => {
    const adapter: CustomerAdapter = {
      fetchPaymentMethods: jest.fn(async () => {
        throw 'offline';
      }),
      attachPaymentMethod: jest.fn(async (id: string) => ({ id })),
      detachPaymentMethod: jest.fn(async (id: string) => ({ id })),
      setSelectedPaymentOption: jest.fn(async () => undefined),
      fetchSelectedPaymentOption: jest.fn(async () => 'pm_1'),
      setupIntentClientSecretForCustomerAttach: jest.fn(
        async () => 'seti_secret'
      ),
    };
    await createCustomerSheet(client(), {
      ...legacy,
      customerAdapter: adapter,
    });
    await listeners.get('onCustomerAdapterFetchPaymentMethodsCallback')!({
      requestId: 'req_string',
    });
    expect(native.customerSheetRequestCallback).toHaveBeenCalledWith({
      requestId: 'req_string',
      error: 'offline',
    });
    delete adapter.fetchPaymentMethods;
    delete adapter.attachPaymentMethod;
    delete adapter.detachPaymentMethod;
    delete adapter.setSelectedPaymentOption;
    delete adapter.fetchSelectedPaymentOption;
    delete adapter.setupIntentClientSecretForCustomerAttach;
    await listeners.get('onCustomerAdapterFetchPaymentMethodsCallback')!({
      requestId: 'req_missing_fetch',
    });
    await listeners.get('onCustomerAdapterAttachPaymentMethodCallback')!({
      requestId: 'req_missing_attach',
      paymentMethodId: 'pm_1',
    });
    await listeners.get('onCustomerAdapterDetachPaymentMethodCallback')!({
      requestId: 'req_missing_detach',
      paymentMethodId: 'pm_1',
    });
    await listeners.get('onCustomerAdapterSetSelectedPaymentOptionCallback')!({
      requestId: 'req_missing_select',
      paymentOption: 'pm_1',
    });
    await listeners.get('onCustomerAdapterFetchSelectedPaymentOptionCallback')!(
      { requestId: 'req_missing_selected' }
    );
    await listeners.get(
      'onCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback'
    )!({ requestId: 'req_missing_setup' });
    expect(native.customerSheetRequestCallback).toHaveBeenCalledWith({
      requestId: 'req_missing_fetch',
      error:
        'Tried to call `fetchPaymentMethods` on your CustomerAdapter, but no matching method was found.',
    });
    expect(native.customerSheetRequestCallback).toHaveBeenCalledWith({
      requestId: 'req_missing_attach',
      error:
        'Tried to call `attachPaymentMethod` on your CustomerAdapter, but no matching method was found.',
    });
    expect(native.customerSheetRequestCallback).toHaveBeenCalledWith({
      requestId: 'req_missing_detach',
      error:
        'Tried to call `detachPaymentMethod` on your CustomerAdapter, but no matching method was found.',
    });
    expect(native.customerSheetRequestCallback).toHaveBeenCalledWith({
      requestId: 'req_missing_select',
      error:
        'Tried to call `setSelectedPaymentOption` on your CustomerAdapter, but no matching method was found.',
    });
    expect(native.customerSheetRequestCallback).toHaveBeenCalledWith({
      requestId: 'req_missing_selected',
      error:
        'Tried to call `fetchSelectedPaymentOption` on your CustomerAdapter, but no matching method was found.',
    });
    expect(native.customerSheetRequestCallback).toHaveBeenCalledWith({
      requestId: 'req_missing_setup',
      error:
        'Tried to call `setupIntentClientSecretForCustomerAttach` on your CustomerAdapter, but no matching method was found.',
    });
  });

  it('reports a Customer Session provider failure with the request id', async () => {
    const provider: ClientSecretProvider = {
      provideSetupIntentClientSecret: jest.fn(async () => 'seti_secret'),
      provideCustomerSessionClientSecret: jest.fn(async () => {
        throw new Error('session unavailable');
      }),
    };
    await createCustomerSheet(client(), {
      intentConfiguration: { paymentMethodTypes: ['card'] },
      clientSecretProvider: provider,
    });
    await listeners.get(
      'onCustomerSessionProviderCustomerSessionClientSecret'
    )!({ requestId: 'req_session_fail' });
    expect(
      native.clientSecretProviderCustomerSessionClientSecretCallback
    ).toHaveBeenCalledWith({
      requestId: 'req_session_fail',
      error: 'session unavailable',
    });
  });
});
