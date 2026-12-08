import {
  DeviceEventEmitter,
  NativeEventEmitter,
  Platform,
  TurboModuleRegistry,
} from 'react-native';
import {
  FailedError,
  TimeoutError,
  createStripeClient,
  resolveClientArgs,
  type StripeClient,
} from '@stripe/react-native-core';
import { createCustomerSheet } from '../src';
import type {
  ClientSecretProvider,
  CreateCustomerSheetOptions,
  CustomerSheetIntentConfiguration,
} from '../src';

const getEnforcing = TurboModuleRegistry.getEnforcing.bind(TurboModuleRegistry);

const native = {
  initCustomerSheet: jest.fn(),
  presentCustomerSheet: jest.fn(),
  retrieveCustomerSheetPaymentOptionSelection: jest.fn(),
  customerAdapterFetchPaymentMethodsCallback: jest.fn(async () => undefined),
  customerAdapterAttachPaymentMethodCallback: jest.fn(async () => undefined),
  customerAdapterDetachPaymentMethodCallback: jest.fn(async () => undefined),
  customerAdapterSetSelectedPaymentOptionCallback: jest.fn(
    async () => undefined
  ),
  customerAdapterFetchSelectedPaymentOptionCallback: jest.fn(
    async () => undefined
  ),
  customerAdapterSetupIntentClientSecretForCustomerAttachCallback: jest.fn(
    async () => undefined
  ),
  clientSecretProviderSetupIntentClientSecretCallback: jest.fn(
    async () => undefined
  ),
  clientSecretProviderCustomerSessionClientSecretCallback: jest.fn(
    async () => undefined
  ),
  customerAdapterCallbackFailed: jest.fn(async () => undefined),
  addListener: jest.fn(),
  removeListeners: jest.fn(),
};

const legacy: CreateCustomerSheetOptions = {
  customerId: 'cus_123',
  customerEphemeralKeySecret: 'ek_test',
  setupIntentClientSecret: 'seti_secret',
  merchantDisplayName: 'Example Ltd.',
  returnURL: 'myapp://stripe-redirect',
  applePayEnabled: true,
  googlePayEnabled: true,
  allowsRemovalOfLastSavedPaymentMethod: false,
};

const paymentOption = { label: 'Visa', image: 'img' };
const paymentMethod = {
  id: 'pm_123',
  liveMode: false,
  customerId: 'cus_123',
};

type XorRejected = {
  customerId: string;
  customerEphemeralKeySecret: string;
  intentConfiguration: CustomerSheetIntentConfiguration;
  clientSecretProvider: ClientSecretProvider;
} extends CreateCustomerSheetOptions
  ? never
  : true;

function client(): StripeClient {
  return createStripeClient({ publishableKey: 'pk_test_customer_sheet' });
}

async function flush(): Promise<void> {
  for (let step = 0; step < 8; step += 1) {
    await Promise.resolve();
  }
}

beforeEach(() => {
  Platform.OS = 'android';
  Object.values(native).forEach((method) => method.mockReset());
  native.initCustomerSheet.mockResolvedValue({});
  native.presentCustomerSheet.mockResolvedValue({});
  native.retrieveCustomerSheetPaymentOptionSelection.mockResolvedValue({});
  native.customerAdapterFetchPaymentMethodsCallback.mockResolvedValue(
    undefined
  );
  native.customerAdapterAttachPaymentMethodCallback.mockResolvedValue(
    undefined
  );
  native.customerAdapterDetachPaymentMethodCallback.mockResolvedValue(
    undefined
  );
  native.customerAdapterSetSelectedPaymentOptionCallback.mockResolvedValue(
    undefined
  );
  native.customerAdapterFetchSelectedPaymentOptionCallback.mockResolvedValue(
    undefined
  );
  native.customerAdapterSetupIntentClientSecretForCustomerAttachCallback.mockResolvedValue(
    undefined
  );
  native.clientSecretProviderSetupIntentClientSecretCallback.mockResolvedValue(
    undefined
  );
  native.clientSecretProviderCustomerSessionClientSecretCallback.mockResolvedValue(
    undefined
  );
  native.customerAdapterCallbackFailed.mockResolvedValue(undefined);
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
  DeviceEventEmitter.removeAllListeners(
    'onCustomerAdapterAttachPaymentMethodCallback'
  );
  DeviceEventEmitter.removeAllListeners(
    'onCustomerAdapterDetachPaymentMethodCallback'
  );
  DeviceEventEmitter.removeAllListeners(
    'onCustomerAdapterSetSelectedPaymentOptionCallback'
  );
  DeviceEventEmitter.removeAllListeners(
    'onCustomerAdapterFetchSelectedPaymentOptionCallback'
  );
  DeviceEventEmitter.removeAllListeners(
    'onCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback'
  );
  DeviceEventEmitter.removeAllListeners(
    'onCustomerSessionProviderSetupIntentClientSecret'
  );
  DeviceEventEmitter.removeAllListeners(
    'onCustomerSessionProviderCustomerSessionClientSecret'
  );
  jest.restoreAllMocks();
});

describe('createCustomerSheet', () => {
  it('keeps legacy customer fields and a customer session exclusive', () => {
    const xor: XorRejected = true;
    void xor;
    const mixedLegacyAndSession = {
      customerId: 'cus_123',
      customerEphemeralKeySecret: 'ek_test',
      setupIntentClientSecret: 'seti_secret',
      intentConfiguration: { paymentMethodTypes: ['card'] },
      clientSecretProvider: {
        provideSetupIntentClientSecret: async () => 'seti_secret',
        provideCustomerSessionClientSecret: async () => ({
          customerId: 'cus_123',
          clientSecret: 'cuss_secret',
        }),
      },
    };
    // @ts-expect-error legacy customer fields and a customer session are exclusive
    const mixed: CreateCustomerSheetOptions = mixedLegacyAndSession;
    void mixed;
  });

  it('installs the client and inits the legacy sheet without adapter functions', async () => {
    const stripe = client();
    const sheet = await createCustomerSheet(stripe, legacy);
    expect(native.initCustomerSheet).toHaveBeenCalledWith(
      {
        customerId: 'cus_123',
        customerEphemeralKeySecret: 'ek_test',
        setupIntentClientSecret: 'seti_secret',
        merchantDisplayName: 'Example Ltd.',
        returnURL: 'myapp://stripe-redirect',
        applePayEnabled: true,
        googlePayEnabled: true,
        allowsRemovalOfLastSavedPaymentMethod: false,
      },
      {},
      resolveClientArgs(stripe)
    );
    expect(sheet.status).toBe('ready');
  });

  it('sends adapter overrides and omits the adapter object', async () => {
    const stripe = client();
    await createCustomerSheet(stripe, {
      ...legacy,
      customerAdapter: {
        fetchPaymentMethods: async () => [],
        detachPaymentMethod: async () => ({ id: 'pm_detached' }),
      },
    });
    expect(native.initCustomerSheet).toHaveBeenCalledWith(
      expect.not.objectContaining({ customerAdapter: expect.anything() }),
      {
        fetchPaymentMethods: true,
        attachPaymentMethod: false,
        detachPaymentMethod: true,
        setSelectedPaymentOption: false,
        fetchSelectedPaymentOption: false,
        setupIntentClientSecretForCustomerAttach: false,
      },
      resolveClientArgs(stripe)
    );
    const params = native.initCustomerSheet.mock.calls[0][0] as Record<
      string,
      unknown
    >;
    expect(params.customerId).toBe('cus_123');
    expect(params.allowsRemovalOfLastSavedPaymentMethod).toBe(false);
  });

  it('throws the native init error', async () => {
    native.initCustomerSheet.mockResolvedValue({
      error: { code: 'Failed', message: 'You must provide `customerId`' },
    });
    await expect(createCustomerSheet(client(), legacy)).rejects.toMatchObject({
      code: 'Failed',
      message: 'You must provide `customerId`',
    });
    await expect(createCustomerSheet(client(), legacy)).rejects.toBeInstanceOf(
      FailedError
    );
  });

  it('surfaces a client mismatch from Android init', async () => {
    native.initCustomerSheet.mockResolvedValueOnce({
      error: {
        code: 'Failed',
        stripeErrorCode: 'client_mismatch',
        message:
          'Customer Sheet on Android can only use the installed Stripe client.',
      },
    });
    await expect(createCustomerSheet(client(), legacy)).rejects.toMatchObject({
      code: 'Failed',
      stripeErrorCode: 'client_mismatch',
      message:
        'Customer Sheet on Android can only use the installed Stripe client.',
    });
  });

  it('resolves selected, canceled, and failed from present', async () => {
    const sheet = await createCustomerSheet(client(), legacy);
    native.presentCustomerSheet.mockImplementationOnce(async () => {
      expect(sheet.status).toBe('presenting');
      return { paymentOption, paymentMethod };
    });
    await expect(
      sheet.present({
        timeout: 30,
        iosPresentationStyle: 'pageSheet',
        iosAnimationStyle: 'slide',
      })
    ).resolves.toEqual({
      status: 'selected',
      paymentOption,
      paymentMethod,
    });
    expect(sheet.status).toBe('ready');
    expect(native.presentCustomerSheet).toHaveBeenCalledWith({
      timeout: 30,
      presentationStyle: 'pageSheet',
      animationStyle: 'slide',
    });

    native.presentCustomerSheet.mockResolvedValueOnce({
      paymentOption,
      error: { code: 'Canceled', message: 'The payment has been canceled' },
    });
    await expect(sheet.present()).resolves.toEqual({ status: 'canceled' });
    expect(native.presentCustomerSheet).toHaveBeenLastCalledWith({});

    native.presentCustomerSheet.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'Card declined' },
    });
    const failed = await sheet.present();
    expect(failed).toEqual({
      status: 'failed',
      error: expect.objectContaining({
        code: 'Failed',
        message: 'Card declined',
      }),
    });
    if (failed.status === 'failed') {
      expect(failed.error).toBeInstanceOf(FailedError);
    }

    native.presentCustomerSheet.mockResolvedValueOnce({
      error: { code: 'Timeout', message: 'The payment has timed out.' },
    });
    const timedOut = await sheet.present({ timeout: 10 });
    expect(timedOut.status).toBe('failed');
    if (timedOut.status === 'failed') {
      expect(timedOut.error).toBeInstanceOf(TimeoutError);
      expect(timedOut.error.message).toBe('The payment has timed out.');
    }
    expect(native.presentCustomerSheet).toHaveBeenLastCalledWith({
      timeout: 10,
    });

    native.presentCustomerSheet.mockResolvedValueOnce({ paymentOption });
    await expect(sheet.present()).resolves.toEqual({
      status: 'selected',
      paymentOption,
    });
    native.presentCustomerSheet.mockResolvedValueOnce({});
    await expect(sheet.present()).resolves.toEqual({ status: 'canceled' });

    native.presentCustomerSheet.mockResolvedValueOnce(null);
    await expect(sheet.present()).resolves.toEqual({ status: 'canceled' });
    native.retrieveCustomerSheetPaymentOptionSelection.mockResolvedValueOnce(
      'selected'
    );
    await expect(sheet.retrievePaymentOptionSelection()).resolves.toEqual({
      status: 'canceled',
    });
  });

  it('retrieves the payment option without presenting', async () => {
    const sheet = await createCustomerSheet(client(), legacy);
    native.retrieveCustomerSheetPaymentOptionSelection.mockResolvedValue({
      paymentOption,
      paymentMethod,
    });
    await expect(sheet.retrievePaymentOptionSelection()).resolves.toEqual({
      status: 'selected',
      paymentOption,
      paymentMethod,
    });
    expect(native.presentCustomerSheet).not.toHaveBeenCalled();
    expect(sheet.status).toBe('ready');

    native.retrieveCustomerSheetPaymentOptionSelection.mockResolvedValue({
      error: { code: 'Canceled' },
    });
    await expect(sheet.retrievePaymentOptionSelection()).resolves.toEqual({
      status: 'canceled',
    });

    native.retrieveCustomerSheetPaymentOptionSelection.mockResolvedValue({
      error: { code: 'Failed', message: 'No customer sheet' },
    });
    await expect(sheet.retrievePaymentOptionSelection()).resolves.toEqual({
      status: 'failed',
      error: expect.objectContaining({
        code: 'Failed',
        message: 'No customer sheet',
      }),
    });
  });

  it('throws when the controller has been destroyed', async () => {
    const sheet = await createCustomerSheet(client(), legacy);
    native.presentCustomerSheet.mockImplementationOnce(async () => {
      await sheet.destroy();
      return { paymentOption };
    });
    await expect(sheet.present()).resolves.toEqual({
      status: 'selected',
      paymentOption,
    });
    expect(sheet.status).toBe('destroyed');
    await sheet.destroy();
    await expect(sheet.present()).rejects.toMatchObject({
      code: 'Failed',
      message: 'This Customer Sheet has been destroyed.',
    });
    await expect(sheet.retrievePaymentOptionSelection()).rejects.toMatchObject({
      code: 'Failed',
      message: 'This Customer Sheet has been destroyed.',
    });
    expect(native.presentCustomerSheet).toHaveBeenCalledTimes(1);
    expect(
      native.retrieveCustomerSheetPaymentOptionSelection
    ).not.toHaveBeenCalled();
  });

  it('answers adapter events for the current controller only', async () => {
    const firstFetch = jest.fn(async () => [{ id: 'pm_first' }]);
    const secondFetch = jest.fn(async () => [{ id: 'pm_second' }]);
    const setSelectedPaymentOption = jest.fn(async () => undefined);
    const firstSecret = jest.fn(async () => 'seti_adapter');
    const first = await createCustomerSheet(client(), {
      ...legacy,
      customerAdapter: {
        fetchPaymentMethods: firstFetch,
        attachPaymentMethod: async (paymentMethodId: string) => ({
          id: paymentMethodId,
        }),
        detachPaymentMethod: async () => ({ id: 'pm_detached' }),
        setSelectedPaymentOption,
        fetchSelectedPaymentOption: async () => 'apple_pay',
        setupIntentClientSecretForCustomerAttach: firstSecret,
      },
    });

    DeviceEventEmitter.emit('onCustomerAdapterFetchPaymentMethodsCallback');
    DeviceEventEmitter.emit('onCustomerAdapterAttachPaymentMethodCallback', {
      paymentMethodId: 'pm_attach',
    });
    DeviceEventEmitter.emit('onCustomerAdapterDetachPaymentMethodCallback', {
      paymentMethodId: 'pm_detach',
    });
    DeviceEventEmitter.emit(
      'onCustomerAdapterSetSelectedPaymentOptionCallback',
      { paymentOption: null }
    );
    DeviceEventEmitter.emit(
      'onCustomerAdapterSetSelectedPaymentOptionCallback',
      { paymentOption: 'apple_pay' }
    );
    DeviceEventEmitter.emit(
      'onCustomerAdapterFetchSelectedPaymentOptionCallback'
    );
    DeviceEventEmitter.emit(
      'onCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback'
    );
    await flush();
    expect(firstFetch).toHaveBeenCalledTimes(1);
    expect(
      native.customerAdapterFetchPaymentMethodsCallback
    ).toHaveBeenCalledWith([{ id: 'pm_first' }]);
    expect(
      native.customerAdapterAttachPaymentMethodCallback
    ).toHaveBeenCalledWith({ id: 'pm_attach' });
    expect(
      native.customerAdapterDetachPaymentMethodCallback
    ).toHaveBeenCalledWith({ id: 'pm_detached' });
    expect(setSelectedPaymentOption).toHaveBeenNthCalledWith(1, null);
    expect(setSelectedPaymentOption).toHaveBeenNthCalledWith(2, 'apple_pay');
    expect(
      native.customerAdapterSetSelectedPaymentOptionCallback
    ).toHaveBeenCalledTimes(2);
    expect(
      native.customerAdapterFetchSelectedPaymentOptionCallback
    ).toHaveBeenCalledWith('apple_pay');
    expect(firstSecret).toHaveBeenCalledTimes(1);
    expect(
      native.customerAdapterSetupIntentClientSecretForCustomerAttachCallback
    ).toHaveBeenCalledWith('seti_adapter');

    const second = await createCustomerSheet(client(), {
      ...legacy,
      customerAdapter: { fetchPaymentMethods: secondFetch },
    });
    native.customerAdapterFetchPaymentMethodsCallback.mockClear();
    native.customerAdapterAttachPaymentMethodCallback.mockClear();
    native.customerAdapterSetupIntentClientSecretForCustomerAttachCallback.mockClear();
    native.presentCustomerSheet.mockClear();
    native.retrieveCustomerSheetPaymentOptionSelection.mockClear();

    DeviceEventEmitter.emit('onCustomerAdapterFetchPaymentMethodsCallback');
    DeviceEventEmitter.emit('onCustomerAdapterAttachPaymentMethodCallback', {
      paymentMethodId: 'pm_attach',
    });
    DeviceEventEmitter.emit(
      'onCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback'
    );
    await flush();
    expect(firstFetch).toHaveBeenCalledTimes(1);
    expect(firstSecret).toHaveBeenCalledTimes(1);
    expect(secondFetch).toHaveBeenCalledTimes(1);
    expect(
      native.customerAdapterFetchPaymentMethodsCallback
    ).toHaveBeenCalledTimes(1);
    expect(
      native.customerAdapterFetchPaymentMethodsCallback
    ).toHaveBeenCalledWith([{ id: 'pm_second' }]);
    expect(
      native.customerAdapterAttachPaymentMethodCallback
    ).not.toHaveBeenCalled();
    expect(
      native.customerAdapterSetupIntentClientSecretForCustomerAttachCallback
    ).not.toHaveBeenCalled();

    await expect(first.present()).rejects.toMatchObject({
      code: 'Failed',
      message: 'This Customer Sheet has been destroyed.',
    });
    await expect(first.retrievePaymentOptionSelection()).rejects.toMatchObject({
      code: 'Failed',
      message: 'This Customer Sheet has been destroyed.',
    });
    expect(native.presentCustomerSheet).not.toHaveBeenCalled();
    expect(
      native.retrieveCustomerSheetPaymentOptionSelection
    ).not.toHaveBeenCalled();

    native.presentCustomerSheet.mockResolvedValueOnce({ paymentOption });
    await expect(second.present()).resolves.toEqual({
      status: 'selected',
      paymentOption,
    });
    expect(native.presentCustomerSheet).toHaveBeenCalledTimes(1);

    await second.destroy();
    DeviceEventEmitter.emit('onCustomerAdapterFetchPaymentMethodsCallback');
    await flush();
    expect(secondFetch).toHaveBeenCalledTimes(1);
    expect(firstFetch).toHaveBeenCalledTimes(1);
  });

  it('does not supply a superseded SetupIntent secret', async () => {
    const firstSecret = jest.fn(async () => 'seti_customer_a');
    const first = await createCustomerSheet(client(), {
      merchantDisplayName: 'Example Ltd.',
      intentConfiguration: { paymentMethodTypes: ['card'] },
      clientSecretProvider: {
        provideSetupIntentClientSecret: firstSecret,
        provideCustomerSessionClientSecret: async () => ({
          customerId: 'cus_a',
          clientSecret: 'cuss_a',
        }),
      },
    });
    const secondSecret = jest.fn(async () => 'seti_customer_b');
    const second = await createCustomerSheet(client(), {
      merchantDisplayName: 'Next Ltd.',
      intentConfiguration: { paymentMethodTypes: ['card'] },
      clientSecretProvider: {
        provideSetupIntentClientSecret: secondSecret,
        provideCustomerSessionClientSecret: async () => ({
          customerId: 'cus_b',
          clientSecret: 'cuss_b',
        }),
      },
    });
    DeviceEventEmitter.emit('onCustomerSessionProviderSetupIntentClientSecret');
    await flush();
    expect(firstSecret).not.toHaveBeenCalled();
    expect(secondSecret).toHaveBeenCalledTimes(1);
    expect(
      native.clientSecretProviderSetupIntentClientSecretCallback
    ).toHaveBeenCalledTimes(1);
    expect(
      native.clientSecretProviderSetupIntentClientSecretCallback
    ).toHaveBeenCalledWith('seti_customer_b');
    await expect(first.present()).rejects.toMatchObject({
      code: 'Failed',
      message: 'This Customer Sheet has been destroyed.',
    });
    expect(native.presentCustomerSheet).not.toHaveBeenCalled();
    native.presentCustomerSheet.mockResolvedValueOnce({ paymentOption });
    await expect(second.present()).resolves.toEqual({
      status: 'selected',
      paymentOption,
    });
  });

  it('reports an adapter rejection to native as a failure', async () => {
    const sheet = await createCustomerSheet(client(), {
      ...legacy,
      customerAdapter: {
        fetchPaymentMethods: async () => {
          throw new Error('fetch failed');
        },
        attachPaymentMethod: async () => {
          throw 'attach failed';
        },
        detachPaymentMethod: async () => {
          throw new Error('detach failed');
        },
        setSelectedPaymentOption: async () => {
          throw new Error('select failed');
        },
        fetchSelectedPaymentOption: async () => {
          throw new Error('selected failed');
        },
        setupIntentClientSecretForCustomerAttach: async () => {
          throw new Error('secret failed');
        },
      },
    });
    DeviceEventEmitter.emit('onCustomerAdapterFetchPaymentMethodsCallback');
    DeviceEventEmitter.emit('onCustomerAdapterAttachPaymentMethodCallback', {
      paymentMethodId: 'pm_attach',
    });
    DeviceEventEmitter.emit('onCustomerAdapterDetachPaymentMethodCallback', {
      paymentMethodId: 'pm_detach',
    });
    DeviceEventEmitter.emit(
      'onCustomerAdapterSetSelectedPaymentOptionCallback',
      { paymentOption: 'apple_pay' }
    );
    DeviceEventEmitter.emit(
      'onCustomerAdapterFetchSelectedPaymentOptionCallback'
    );
    DeviceEventEmitter.emit(
      'onCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback'
    );
    await flush();
    expect(
      native.customerAdapterFetchPaymentMethodsCallback
    ).not.toHaveBeenCalled();
    expect(native.customerAdapterCallbackFailed).toHaveBeenCalledWith(
      'fetchPaymentMethods',
      'fetch failed'
    );
    expect(native.customerAdapterCallbackFailed).toHaveBeenCalledWith(
      'attachPaymentMethod',
      'attach failed'
    );
    expect(native.customerAdapterCallbackFailed).toHaveBeenCalledWith(
      'detachPaymentMethod',
      'detach failed'
    );
    expect(native.customerAdapterCallbackFailed).toHaveBeenCalledWith(
      'setSelectedPaymentOption',
      'select failed'
    );
    expect(native.customerAdapterCallbackFailed).toHaveBeenCalledWith(
      'fetchSelectedPaymentOption',
      'selected failed'
    );
    expect(native.customerAdapterCallbackFailed).toHaveBeenCalledWith(
      'setupIntentClientSecretForCustomerAttach',
      'secret failed'
    );
    await sheet.destroy();

    const session = await createCustomerSheet(client(), {
      merchantDisplayName: 'Example Ltd.',
      intentConfiguration: { paymentMethodTypes: ['card'] },
      clientSecretProvider: {
        provideSetupIntentClientSecret: async () => {
          throw new Error('setup failed');
        },
        provideCustomerSessionClientSecret: async () => ({
          customerId: 'cus_123',
          clientSecret: 'cuss_secret',
        }),
      },
    });
    DeviceEventEmitter.emit('onCustomerSessionProviderSetupIntentClientSecret');
    await flush();
    expect(
      native.clientSecretProviderSetupIntentClientSecretCallback
    ).not.toHaveBeenCalled();
    expect(native.customerAdapterCallbackFailed).toHaveBeenCalledWith(
      'setupIntentClientSecret',
      'setup failed'
    );
    await session.destroy();
  });

  it('does not answer a fetch that resolves after the sheet is destroyed', async () => {
    let releaseFetch: (
      methods:
        | Array<Record<string, unknown>>
        | PromiseLike<Array<Record<string, unknown>>>
    ) => void = () => undefined;
    let rejectSecret: (error: Error) => void = () => undefined;
    const sheet = await createCustomerSheet(client(), {
      ...legacy,
      customerAdapter: {
        fetchPaymentMethods: () =>
          new Promise<Array<Record<string, unknown>>>((resolve) => {
            releaseFetch = resolve;
          }),
      },
    });
    DeviceEventEmitter.emit('onCustomerAdapterFetchPaymentMethodsCallback');
    await sheet.destroy();
    releaseFetch([{ id: 'pm_late' }]);
    await flush();
    expect(
      native.customerAdapterFetchPaymentMethodsCallback
    ).not.toHaveBeenCalled();
    expect(native.customerAdapterCallbackFailed).not.toHaveBeenCalled();

    const session = await createCustomerSheet(client(), {
      merchantDisplayName: 'Example Ltd.',
      intentConfiguration: { paymentMethodTypes: ['card'] },
      clientSecretProvider: {
        provideSetupIntentClientSecret: async () => 'seti_secret',
        provideCustomerSessionClientSecret: () =>
          new Promise((_resolve, reject) => {
            rejectSecret = reject;
          }),
      },
    });
    DeviceEventEmitter.emit(
      'onCustomerSessionProviderCustomerSessionClientSecret',
      { requestId: 'req-late' }
    );
    await session.destroy();
    rejectSecret(new Error('late'));
    await flush();
    expect(
      native.clientSecretProviderCustomerSessionClientSecretCallback
    ).not.toHaveBeenCalled();
  });

  it('throws a StripeError for a null client and keeps the previous sheet', async () => {
    const sheet = await createCustomerSheet(client(), legacy);
    await expect(
      createCustomerSheet(null as unknown as StripeClient, legacy)
    ).rejects.toBeInstanceOf(FailedError);
    await expect(
      createCustomerSheet(null as unknown as StripeClient, legacy)
    ).rejects.toMatchObject({
      code: 'Failed',
      message: 'createCustomerSheet requires a StripeClient.',
    });
    expect(native.initCustomerSheet).toHaveBeenCalledTimes(1);
    native.presentCustomerSheet.mockResolvedValueOnce({ paymentOption });
    await expect(sheet.present()).resolves.toEqual({
      status: 'selected',
      paymentOption,
    });
  });

  it('keeps the previous controller when the next init fails', async () => {
    const fetchPaymentMethods = jest.fn(async () => [{ id: 'pm_live' }]);
    const sheet = await createCustomerSheet(client(), {
      ...legacy,
      customerAdapter: { fetchPaymentMethods },
    });
    native.initCustomerSheet.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'You must provide `customerId`' },
    });
    await expect(createCustomerSheet(client(), legacy)).rejects.toMatchObject({
      code: 'Failed',
      message: 'You must provide `customerId`',
    });
    DeviceEventEmitter.emit('onCustomerAdapterFetchPaymentMethodsCallback');
    await flush();
    expect(fetchPaymentMethods).toHaveBeenCalledTimes(1);
    expect(
      native.customerAdapterFetchPaymentMethodsCallback
    ).toHaveBeenCalledWith([{ id: 'pm_live' }]);
    native.presentCustomerSheet.mockResolvedValueOnce({ paymentOption });
    await expect(sheet.present()).resolves.toEqual({
      status: 'selected',
      paymentOption,
    });
    await sheet.destroy();
  });

  it('delivers adapter events through the iOS emitter', async () => {
    Platform.OS = 'ios';
    const handlers = new Map<
      string,
      (payload: Record<string, unknown>) => void
    >();
    const remove = jest.fn((event: string) => {
      handlers.delete(event);
    });
    jest
      .spyOn(NativeEventEmitter.prototype, 'addListener')
      .mockImplementation((event, handler) => {
        const name = event as string;
        handlers.set(
          name,
          handler as (payload: Record<string, unknown>) => void
        );
        return { remove: () => remove(name) } as never;
      });
    const fetchPaymentMethods = jest.fn(async () => [{ id: 'pm_ios' }]);
    const sheet = await createCustomerSheet(client(), {
      ...legacy,
      customerAdapter: { fetchPaymentMethods },
    });
    handlers.get('onCustomerAdapterFetchPaymentMethodsCallback')?.({});
    await flush();
    expect(fetchPaymentMethods).toHaveBeenCalledTimes(1);
    expect(
      native.customerAdapterFetchPaymentMethodsCallback
    ).toHaveBeenCalledWith([{ id: 'pm_ios' }]);
    await sheet.destroy();
    expect(remove).toHaveBeenCalledWith(
      'onCustomerAdapterFetchPaymentMethodsCallback'
    );
    expect(handlers.has('onCustomerAdapterFetchPaymentMethodsCallback')).toBe(
      false
    );
    expect(fetchPaymentMethods).toHaveBeenCalledTimes(1);
  });

  it('scopes customer session provider listeners to the controller', async () => {
    const provideSetupIntentClientSecret = jest.fn(async () => 'seti_session');
    const provideCustomerSessionClientSecret = jest
      .fn()
      .mockResolvedValueOnce({
        customerId: 'cus_123',
        clientSecret: 'cuss_secret',
      })
      .mockRejectedValueOnce(new Error('session expired'))
      .mockRejectedValueOnce('unavailable');
    const stripe = client();
    const sheet = await createCustomerSheet(stripe, {
      merchantDisplayName: 'Example Ltd.',
      returnURL: 'myapp://stripe-redirect',
      intentConfiguration: {
        paymentMethodTypes: ['card'],
        onBehalfOf: 'acct_123',
      },
      clientSecretProvider: {
        provideSetupIntentClientSecret,
        provideCustomerSessionClientSecret,
      },
    });
    expect(native.initCustomerSheet).toHaveBeenCalledWith(
      {
        merchantDisplayName: 'Example Ltd.',
        returnURL: 'myapp://stripe-redirect',
        intentConfiguration: {
          paymentMethodTypes: ['card'],
          onBehalfOf: 'acct_123',
        },
      },
      {},
      resolveClientArgs(stripe)
    );
    const params = native.initCustomerSheet.mock.calls[0][0] as Record<
      string,
      unknown
    >;
    expect(params).not.toHaveProperty('clientSecretProvider');
    expect(params).not.toHaveProperty('customerId');
    expect(params).not.toHaveProperty('customerEphemeralKeySecret');
    expect(params).not.toHaveProperty('setupIntentClientSecret');

    DeviceEventEmitter.emit('onCustomerSessionProviderSetupIntentClientSecret');
    DeviceEventEmitter.emit(
      'onCustomerSessionProviderCustomerSessionClientSecret',
      { requestId: 'req_ok' }
    );
    await flush();
    expect(
      native.clientSecretProviderSetupIntentClientSecretCallback
    ).toHaveBeenCalledWith('seti_session');
    expect(
      native.clientSecretProviderCustomerSessionClientSecretCallback
    ).toHaveBeenCalledWith({
      requestId: 'req_ok',
      customerId: 'cus_123',
      clientSecret: 'cuss_secret',
    });

    DeviceEventEmitter.emit(
      'onCustomerSessionProviderCustomerSessionClientSecret',
      { requestId: 'req_err' }
    );
    await flush();
    expect(
      native.clientSecretProviderCustomerSessionClientSecretCallback
    ).toHaveBeenCalledWith({
      requestId: 'req_err',
      error: 'session expired',
    });

    DeviceEventEmitter.emit(
      'onCustomerSessionProviderCustomerSessionClientSecret',
      { requestId: 'req_str' }
    );
    await flush();
    expect(
      native.clientSecretProviderCustomerSessionClientSecretCallback
    ).toHaveBeenCalledWith({
      requestId: 'req_str',
      error: 'unavailable',
    });

    await sheet.destroy();
    provideSetupIntentClientSecret.mockClear();
    native.clientSecretProviderCustomerSessionClientSecretCallback.mockClear();
    DeviceEventEmitter.emit('onCustomerSessionProviderSetupIntentClientSecret');
    DeviceEventEmitter.emit(
      'onCustomerSessionProviderCustomerSessionClientSecret',
      { requestId: 'req_after' }
    );
    await flush();
    expect(provideSetupIntentClientSecret).not.toHaveBeenCalled();
    expect(
      native.clientSecretProviderCustomerSessionClientSecretCallback
    ).not.toHaveBeenCalled();
  });
});
