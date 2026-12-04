import {
  DeviceEventEmitter,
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
import {
  createFlowController,
  createPaymentSheet,
  resetPaymentSheetCustomer,
} from '../src';
import type { CreatePaymentSheetOptions } from '../src';

const getEnforcing = TurboModuleRegistry.getEnforcing.bind(TurboModuleRegistry);

const native = {
  initPaymentSheet: jest.fn(),
  presentPaymentSheet: jest.fn(),
  confirmPaymentSheetPayment: jest.fn(),
  resetPaymentSheetCustomer: jest.fn(),
  intentCreationCallback: jest.fn(async () => undefined),
  confirmationTokenCreationCallback: jest.fn(async () => undefined),
  customPaymentMethodResultCallback: jest.fn(async () => undefined),
  configureOrderTracking: jest.fn(async () => undefined),
  addListener: jest.fn(),
  removeListeners: jest.fn(),
};

const secret = 'pi_abc_secret_xyz';
const ready: CreatePaymentSheetOptions = {
  merchantDisplayName: 'Example Ltd.',
  paymentIntentClientSecret: secret,
  returnURL: 'myapp://stripe-redirect',
};

function client(): StripeClient {
  return createStripeClient({ publishableKey: 'pk_test_sheet' });
}

async function settled(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

beforeEach(() => {
  Platform.OS = 'android';
  Object.values(native).forEach((method) => method.mockReset());
  native.initPaymentSheet.mockResolvedValue({});
  native.presentPaymentSheet.mockResolvedValue({});
  native.confirmPaymentSheetPayment.mockResolvedValue({});
  native.resetPaymentSheetCustomer.mockResolvedValue(null);
  native.intentCreationCallback.mockResolvedValue(undefined);
  native.confirmationTokenCreationCallback.mockResolvedValue(undefined);
  native.customPaymentMethodResultCallback.mockResolvedValue(undefined);
  native.configureOrderTracking.mockResolvedValue(undefined);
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
  DeviceEventEmitter.removeAllListeners('onConfirmHandlerCallback');
  DeviceEventEmitter.removeAllListeners('onConfirmationTokenHandlerCallback');
  DeviceEventEmitter.removeAllListeners(
    'onCustomPaymentMethodConfirmHandlerCallback'
  );
  DeviceEventEmitter.removeAllListeners('onOrderTrackingCallback');
  jest.restoreAllMocks();
});

describe('createPaymentSheet', () => {
  it('passes the call client and inits a non-custom sheet', async () => {
    const stripe = client();
    const sheet = await createPaymentSheet(stripe, {
      ...ready,
      appearance: { colors: { primary: '#fff' } },
    });
    expect(native.initPaymentSheet).toHaveBeenCalledWith({
      merchantDisplayName: 'Example Ltd.',
      paymentIntentClientSecret: secret,
      returnURL: 'myapp://stripe-redirect',
      appearance: { colors: { primary: '#fff' } },
      customFlow: false,
    }, resolveClientArgs(stripe));
    expect(sheet.status).toBe('ready');
    expect(sheet).not.toHaveProperty('confirm');
  });

  it('does not pass a checkout handle to native', async () => {
    const stripe = client();
    await createPaymentSheet(stripe, {
      ...ready,
      checkout: { id: 'cs_test' },
    } as CreatePaymentSheetOptions);
    expect(native.initPaymentSheet).toHaveBeenCalledWith(
      {
        merchantDisplayName: 'Example Ltd.',
        paymentIntentClientSecret: secret,
        returnURL: 'myapp://stripe-redirect',
        customFlow: false,
      },
      resolveClientArgs(stripe)
    );
    expect(native.initPaymentSheet.mock.calls[0][0]).not.toHaveProperty(
      'checkout'
    );
  });

  it('rejects an empty merchantDisplayName before native init', async () => {
    await expect(
      createPaymentSheet(client(), {
        ...ready,
        merchantDisplayName: '',
      })
    ).rejects.toEqual(
      expect.objectContaining({
        code: 'Failed',
        message: 'merchantDisplayName cannot be empty or null.',
      })
    );
    await expect(
      createPaymentSheet(client(), {
        ...ready,
        merchantDisplayName: undefined as unknown as string,
      })
    ).rejects.toBeInstanceOf(FailedError);
    expect(native.initPaymentSheet).not.toHaveBeenCalled();
  });

  it('rejects a PaymentIntent client secret in the wrong format', async () => {
    await expect(
      createPaymentSheet(client(), {
        ...ready,
        paymentIntentClientSecret: 'not_a_client_secret',
      })
    ).rejects.toMatchObject({
      code: 'Failed',
      message:
        '`secret` format does not match expected client secret formatting.',
    });
    await createPaymentSheet(client(), {
      merchantDisplayName: 'Example Ltd.',
      returnURL: 'myapp://stripe-redirect',
    });
    await createPaymentSheet(client(), {
      ...ready,
      paymentIntentClientSecret: '',
    });
    expect(native.initPaymentSheet).toHaveBeenCalledTimes(2);
    expect(native.initPaymentSheet).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        merchantDisplayName: 'Example Ltd.',
        returnURL: 'myapp://stripe-redirect',
        customFlow: false,
      }),
      resolveClientArgs(client())
    );
    expect(
      (native.initPaymentSheet.mock.calls[0][0] as Record<string, unknown>)
        .paymentIntentClientSecret
    ).toBeUndefined();
    expect(native.initPaymentSheet).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        merchantDisplayName: 'Example Ltd.',
        paymentIntentClientSecret: '',
        returnURL: 'myapp://stripe-redirect',
        customFlow: false,
      }),
      resolveClientArgs(client())
    );
  });

  it('rejects an intent configuration that sets both confirm handlers', async () => {
    await expect(
      createPaymentSheet(client(), {
        merchantDisplayName: 'Example Ltd.',
        returnURL: 'myapp://stripe-redirect',
        intent: {
          mode: {
            type: 'payment',
            amount: 100,
            currencyCode: 'usd',
            captureMethod: 'Automatic',
          },
          confirmHandler: jest.fn(),
          confirmationTokenConfirmHandler: jest.fn(),
        },
      })
    ).rejects.toMatchObject({
      code: 'Failed',
      message:
        'You must provide either `confirmHandler` or `confirmationTokenConfirmHandler`, but not both',
    });
    expect(native.initPaymentSheet).not.toHaveBeenCalled();
  });

  it('throws the native init error', async () => {
    native.initPaymentSheet.mockResolvedValue({
      error: { code: 'Failed', message: 'Appearance failed' },
    });
    await expect(createPaymentSheet(client(), ready)).rejects.toMatchObject({
      code: 'Failed',
      message: 'Appearance failed',
    });
  });

  it('throws when native init rejects', async () => {
    native.initPaymentSheet.mockRejectedValue(new Error('bridge down'));
    await expect(createPaymentSheet(client(), ready)).rejects.toMatchObject({
      code: 'Failed',
      message: 'bridge down',
    });
  });

  it('accepts a null init result', async () => {
    native.initPaymentSheet.mockResolvedValue(null);
    const sheet = await createPaymentSheet(client(), ready);
    expect(sheet.status).toBe('ready');
  });

  it('warns on iOS when returnURL is missing and stays quiet otherwise', async () => {
    const warn = jest
      .spyOn(console, 'warn')
      .mockImplementation(() => undefined);
    Platform.OS = 'ios';
    await createPaymentSheet(client(), {
      merchantDisplayName: 'Example Ltd.',
      paymentIntentClientSecret: secret,
    });
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("'createPaymentSheet'")
    );
    warn.mockClear();
    await createPaymentSheet(client(), ready);
    expect(warn).not.toHaveBeenCalled();
    Platform.OS = 'android';
    await createPaymentSheet(client(), {
      merchantDisplayName: 'Example Ltd.',
      paymentIntentClientSecret: secret,
    });
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('maps present results and passes timeout', async () => {
    const sheet = await createPaymentSheet(client(), ready);
    native.presentPaymentSheet.mockImplementationOnce(async () => {
      expect(sheet.status).toBe('presenting');
      return {};
    });
    await expect(sheet.present()).resolves.toEqual({ status: 'completed' });
    expect(native.presentPaymentSheet).toHaveBeenCalledWith({});
    expect(sheet.status).toBe('ready');

    native.presentPaymentSheet.mockResolvedValueOnce({
      error: { code: 'Canceled', message: 'The payment has been canceled' },
    });
    await expect(sheet.present({ timeout: 50 })).resolves.toEqual({
      status: 'canceled',
    });
    expect(native.presentPaymentSheet).toHaveBeenCalledWith({ timeout: 50 });

    native.presentPaymentSheet.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'Card declined' },
    });
    await expect(sheet.present()).resolves.toEqual({
      status: 'failed',
      error: expect.objectContaining({
        code: 'Failed',
        message: 'Card declined',
      }),
    });

    native.presentPaymentSheet.mockResolvedValueOnce({
      error: { code: 'Timeout', message: 'The payment has timed out.' },
    });
    const timedOut = await sheet.present();
    expect(timedOut.status).toBe('failed');
    if (timedOut.status === 'failed') {
      expect(timedOut.error).toBeInstanceOf(TimeoutError);
      expect(timedOut.error.message).toBe('The payment has timed out.');
    }
  });

  it('stays destroyed when destroy runs during present', async () => {
    const sheet = await createPaymentSheet(client(), ready);
    native.presentPaymentSheet.mockImplementationOnce(async () => {
      await sheet.destroy();
      return {};
    });
    await expect(sheet.present()).resolves.toEqual({ status: 'completed' });
    expect(sheet.status).toBe('destroyed');
    await sheet.destroy();
    await expect(sheet.present()).rejects.toMatchObject({
      code: 'Failed',
      message: 'This Payment Sheet has been destroyed.',
    });
  });

  it('refuses update for a client secret and after destroy', async () => {
    const sheet = await createPaymentSheet(client(), ready);
    await expect(
      sheet.update({
        mode: {
          type: 'payment',
          amount: 1,
          currencyCode: 'usd',
          captureMethod: 'Automatic',
        },
      })
    ).rejects.toMatchObject({
      message:
        'update is not supported when the sheet was created with a client secret.',
    });
    await sheet.destroy();
    await expect(sheet.update({})).rejects.toMatchObject({
      message: 'This Payment Sheet has been destroyed.',
    });
    expect(native.initPaymentSheet).toHaveBeenCalledTimes(1);
  });

  it('forwards apple pay fields without the order-tracking function', async () => {
    const setOrderTracking = jest.fn();
    await createPaymentSheet(client(), {
      ...ready,
      applePay: { merchantCountryCode: 'US', setOrderTracking },
      customPaymentMethodConfiguration: {
        confirmCustomPaymentMethodCallback: jest.fn(),
        initialSelectedCustomPaymentMethodId: 'cpmt_1',
      },
    });
    expect(native.initPaymentSheet).toHaveBeenCalledWith({
      merchantDisplayName: 'Example Ltd.',
      paymentIntentClientSecret: secret,
      returnURL: 'myapp://stripe-redirect',
      customFlow: false,
      applePay: { merchantCountryCode: 'US' },
      customPaymentMethodConfiguration: {
        initialSelectedCustomPaymentMethodId: 'cpmt_1',
      },
    }, resolveClientArgs(client()));
  });
});

describe('createFlowController', () => {
  it('inits custom flow and keeps the selected payment option', async () => {
    native.initPaymentSheet.mockResolvedValue({
      paymentOption: { label: 'Card', image: 'img' },
    });
    const onConfirm = jest.fn(async () => ({
      clientSecret: 'pi_created_secret_value',
    }));
    const stripe = client();
    const controller = await createFlowController(stripe, {
      merchantDisplayName: 'Example Ltd.',
      returnURL: 'myapp://stripe-redirect',
      intent: {
        mode: {
          type: 'payment',
          amount: 1099,
          currencyCode: 'usd',
          captureMethod: 'Automatic',
        },
        onConfirm,
      },
    });
    expect(native.initPaymentSheet).toHaveBeenCalledWith({
      merchantDisplayName: 'Example Ltd.',
      returnURL: 'myapp://stripe-redirect',
      customFlow: true,
      intentConfiguration: {
        mode: {
          type: 'payment',
          amount: 1099,
          currencyCode: 'usd',
          captureMethod: 'Automatic',
        },
        confirmHandler: true,
      },
    }, resolveClientArgs(stripe));
    expect(controller.paymentOption).toEqual({ label: 'Card', image: 'img' });
    expect(controller.status).toBe('ready');

    native.presentPaymentSheet.mockResolvedValue({
      paymentOption: { label: 'Visa', image: 'visa' },
    });
    await expect(controller.present()).resolves.toEqual({
      status: 'selected',
      paymentOption: { label: 'Visa', image: 'visa' },
    });
    expect(controller.paymentOption).toEqual({ label: 'Visa', image: 'visa' });

    DeviceEventEmitter.emit('onConfirmHandlerCallback', {
      paymentMethod: { id: 'pm_123' },
      shouldSavePaymentMethod: true,
    });
    await settled();
    expect(onConfirm).toHaveBeenCalledWith({
      type: 'paymentMethod',
      paymentMethod: { id: 'pm_123' },
      shouldSavePaymentMethod: true,
    });
    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      clientSecret: 'pi_created_secret_value',
    });
  });

  it('reports a missing client secret and a thrown confirm handler', async () => {
    const onConfirm = jest
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(new Error('server down'))
      .mockRejectedValueOnce('nope');
    const controller = await createFlowController(client(), {
      merchantDisplayName: 'Example Ltd.',
      returnURL: 'myapp://stripe-redirect',
      intent: {
        mode: {
          type: 'setup',
          currencyCode: 'usd',
          setupFutureUsage: 'OffSession',
        },
        onConfirm,
      },
    });
    DeviceEventEmitter.emit('onConfirmHandlerCallback', {
      paymentMethod: { id: 'pm_123' },
      shouldSavePaymentMethod: false,
    });
    await settled();
    DeviceEventEmitter.emit('onConfirmHandlerCallback', {
      paymentMethod: { id: 'pm_123' },
      shouldSavePaymentMethod: false,
    });
    await settled();
    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      error: {
        code: 'Failed',
        message: 'Missing client secret',
        localizedMessage: 'Missing client secret',
      },
    });
    DeviceEventEmitter.emit('onConfirmHandlerCallback', {
      paymentMethod: { id: 'pm_123' },
      shouldSavePaymentMethod: 0,
    });
    await settled();
    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      error: {
        code: 'Failed',
        message: 'server down',
        localizedMessage: 'server down',
      },
    });
    DeviceEventEmitter.emit('onConfirmHandlerCallback', {
      paymentMethod: { id: 'pm_123' },
    });
    await settled();
    expect(native.intentCreationCallback).toHaveBeenLastCalledWith({
      error: {
        code: 'Failed',
        message: 'The operation failed',
        localizedMessage: 'The operation failed',
      },
    });
    await controller.destroy();
    native.intentCreationCallback.mockClear();
    DeviceEventEmitter.emit('onConfirmHandlerCallback', {
      paymentMethod: { id: 'pm_123' },
      shouldSavePaymentMethod: true,
    });
    await settled();
    expect(native.intentCreationCallback).not.toHaveBeenCalled();
  });

  it('wires a single confirmHandler to the intent callback', async () => {
    const confirmHandler = jest.fn((_paymentMethod, _shouldSave, callback) => {
      callback({ clientSecret: 'pi_from_handler_secret_value' });
    });
    await createFlowController(client(), {
      merchantDisplayName: 'Example Ltd.',
      returnURL: 'myapp://stripe-redirect',
      intent: {
        mode: {
          type: 'payment',
          amount: 100,
          currencyCode: 'usd',
          captureMethod: 'Automatic',
        },
        paymentMethodTypes: ['card'],
        confirmHandler,
      },
    });
    expect(native.initPaymentSheet).toHaveBeenCalledWith(
      expect.objectContaining({
        customFlow: true,
        intentConfiguration: {
          mode: {
            type: 'payment',
            amount: 100,
            currencyCode: 'usd',
            captureMethod: 'Automatic',
          },
          paymentMethodTypes: ['card'],
          confirmHandler: true,
        },
      }),
      resolveClientArgs(client())
    );
    DeviceEventEmitter.emit('onConfirmHandlerCallback', {
      paymentMethod: { id: 'pm_123' },
      shouldSavePaymentMethod: false,
    });
    await settled();
    expect(confirmHandler).toHaveBeenCalledWith(
      { id: 'pm_123' },
      false,
      expect.any(Function)
    );
    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      clientSecret: 'pi_from_handler_secret_value',
    });
  });

  it('wires a confirmation token handler', async () => {
    const confirmationTokenConfirmHandler = jest.fn((_token, callback) => {
      callback({
        error: {
          code: 'Failed' as const,
          message: 'token failed',
          localizedMessage: 'token failed',
        },
      });
    });
    await createPaymentSheet(client(), {
      merchantDisplayName: 'Example Ltd.',
      returnURL: 'myapp://stripe-redirect',
      intent: {
        mode: {
          type: 'payment',
          amount: 100,
          currencyCode: 'usd',
          captureMethod: 'Automatic',
        },
        confirmationTokenConfirmHandler,
      },
    });
    expect(native.initPaymentSheet).toHaveBeenCalledWith(
      expect.objectContaining({
        intentConfiguration: {
          mode: {
            type: 'payment',
            amount: 100,
            currencyCode: 'usd',
            captureMethod: 'Automatic',
          },
          confirmationTokenConfirmHandler: true,
        },
      }),
      resolveClientArgs(client())
    );
    DeviceEventEmitter.emit('onConfirmationTokenHandlerCallback', {
      confirmationToken: { id: 'ct_123' },
    });
    await settled();
    expect(confirmationTokenConfirmHandler).toHaveBeenCalledWith(
      { id: 'ct_123' },
      expect.any(Function)
    );
    expect(native.confirmationTokenCreationCallback).toHaveBeenCalledWith({
      error: {
        code: 'Failed',
        message: 'token failed',
        localizedMessage: 'token failed',
      },
    });
  });

  it('sends an intent with no handler through to native', async () => {
    await createPaymentSheet(client(), {
      merchantDisplayName: 'Example Ltd.',
      returnURL: 'myapp://stripe-redirect',
      intent: {
        mode: {
          type: 'payment',
          amount: 100,
          currencyCode: 'usd',
          captureMethod: 'Automatic',
        },
        onBehalfOf: 'acct_1',
      },
    });
    expect(native.initPaymentSheet).toHaveBeenCalledWith({
      merchantDisplayName: 'Example Ltd.',
      returnURL: 'myapp://stripe-redirect',
      customFlow: false,
      intentConfiguration: {
        mode: {
          type: 'payment',
          amount: 100,
          currencyCode: 'usd',
          captureMethod: 'Automatic',
        },
        onBehalfOf: 'acct_1',
      },
    }, resolveClientArgs(client()));
  });

  it('resolves canceled when a newer update supersedes an in-flight update', async () => {
    const controller = await createFlowController(client(), {
      merchantDisplayName: 'Example Ltd.',
      returnURL: 'myapp://stripe-redirect',
      intent: {
        mode: {
          type: 'payment',
          amount: 100,
          currencyCode: 'usd',
          captureMethod: 'Automatic',
        },
      },
    });
    let releaseBlocked: () => void = () => undefined;
    let blockNextUpdate = true;
    native.initPaymentSheet.mockImplementation(async () => {
      if (blockNextUpdate) {
        blockNextUpdate = false;
        await new Promise<void>((resolve) => {
          releaseBlocked = resolve;
        });
      }
      return {};
    });
    const first = controller.update({
      mode: {
        type: 'payment',
        amount: 200,
        currencyCode: 'usd',
        captureMethod: 'Automatic',
      },
    });
    await Promise.resolve();
    const second = controller.update({
      mode: {
        type: 'payment',
        amount: 300,
        currencyCode: 'usd',
        captureMethod: 'Automatic',
      },
    });
    await expect(second).resolves.toBe('succeeded');
    releaseBlocked();
    await expect(first).resolves.toBe('canceled');
    expect(native.initPaymentSheet).toHaveBeenLastCalledWith(
      expect.objectContaining({
        intentConfiguration: expect.objectContaining({
          mode: {
            type: 'payment',
            amount: 300,
            currencyCode: 'usd',
            captureMethod: 'Automatic',
          },
        }),
      }),
      resolveClientArgs(client())
    );
  });

  it('resolves canceled when a superseded update init fails', async () => {
    const controller = await createFlowController(client(), {
      merchantDisplayName: 'Example Ltd.',
      returnURL: 'myapp://stripe-redirect',
      intent: {
        mode: {
          type: 'payment',
          amount: 100,
          currencyCode: 'usd',
          captureMethod: 'Automatic',
        },
      },
    });
    let releaseBlocked: () => void = () => undefined;
    let blockNextUpdate = true;
    native.initPaymentSheet.mockImplementation(async () => {
      if (blockNextUpdate) {
        blockNextUpdate = false;
        await new Promise<void>((resolve) => {
          releaseBlocked = resolve;
        });
        throw new Error('stale init failed');
      }
      return {};
    });
    const first = controller.update({
      mode: {
        type: 'payment',
        amount: 200,
        currencyCode: 'usd',
        captureMethod: 'Automatic',
      },
    });
    await Promise.resolve();
    const second = controller.update({
      mode: {
        type: 'payment',
        amount: 300,
        currencyCode: 'usd',
        captureMethod: 'Automatic',
      },
    });
    await expect(second).resolves.toBe('succeeded');
    releaseBlocked();
    await expect(first).resolves.toBe('canceled');
  });

  it('updates an intent and swaps the confirm handler', async () => {
    const first = jest.fn(async () => ({
      clientSecret: 'pi_first_secret_aaa',
    }));
    const second = jest.fn(async () => ({
      clientSecret: 'pi_second_secret_bbb',
    }));
    const controller = await createFlowController(client(), {
      merchantDisplayName: 'Example Ltd.',
      returnURL: 'myapp://stripe-redirect',
      intent: {
        mode: {
          type: 'payment',
          amount: 100,
          currencyCode: 'usd',
          captureMethod: 'Automatic',
        },
        onConfirm: first,
      },
    });
    await expect(
      controller.update({
        mode: {
          type: 'payment',
          amount: 250,
          currencyCode: 'usd',
          captureMethod: 'Automatic',
        },
      })
    ).resolves.toBe('succeeded');
    expect(native.initPaymentSheet).toHaveBeenLastCalledWith({
      merchantDisplayName: 'Example Ltd.',
      returnURL: 'myapp://stripe-redirect',
      customFlow: true,
      intentConfiguration: {
        mode: {
          type: 'payment',
          amount: 250,
          currencyCode: 'usd',
          captureMethod: 'Automatic',
        },
        confirmHandler: true,
      },
    }, resolveClientArgs(client()));
    DeviceEventEmitter.emit('onConfirmHandlerCallback', {
      paymentMethod: { id: 'pm_123' },
      shouldSavePaymentMethod: true,
    });
    await settled();
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();

    await controller.update({ onConfirm: second });
    DeviceEventEmitter.emit('onConfirmHandlerCallback', {
      paymentMethod: { id: 'pm_456' },
      shouldSavePaymentMethod: false,
    });
    await settled();
    expect(second).toHaveBeenCalledWith({
      type: 'paymentMethod',
      paymentMethod: { id: 'pm_456' },
      shouldSavePaymentMethod: false,
    });
    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      clientSecret: 'pi_second_secret_bbb',
    });
  });

  it('keeps the previous handler when an update fails', async () => {
    const onConfirm = jest.fn(async () => ({
      clientSecret: 'pi_kept_secret_value',
    }));
    const controller = await createFlowController(client(), {
      merchantDisplayName: 'Example Ltd.',
      returnURL: 'myapp://stripe-redirect',
      intent: {
        mode: {
          type: 'payment',
          amount: 100,
          currencyCode: 'usd',
          captureMethod: 'Automatic',
        },
        onConfirm,
      },
    });
    native.initPaymentSheet.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'amount changed' },
    });
    await expect(
      controller.update({
        mode: {
          type: 'payment',
          amount: 1,
          currencyCode: 'usd',
          captureMethod: 'Automatic',
        },
      })
    ).resolves.toBe('failed');
    DeviceEventEmitter.emit('onConfirmHandlerCallback', {
      paymentMethod: { id: 'pm_123' },
      shouldSavePaymentMethod: true,
    });
    await settled();
    expect(onConfirm).toHaveBeenCalledTimes(1);
    await expect(controller.confirm()).resolves.toEqual({
      status: 'completed',
    });
    native.confirmPaymentSheetPayment.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'confirm failed' },
    });
    await expect(controller.confirm()).resolves.toEqual({
      status: 'failed',
      error: expect.objectContaining({ message: 'confirm failed' }),
    });
    await controller.destroy();
    await expect(controller.confirm()).rejects.toMatchObject({
      message: 'This Payment Sheet has been destroyed.',
    });
  });

  it('delivers custom payment method and order tracking callbacks', async () => {
    const confirmCustomPaymentMethodCallback = jest.fn(
      (_method, _billing, done) => {
        done({ status: 'completed' });
      }
    );
    const setOrderTracking = jest.fn(
      (
        completion: (
          orderTypeIdentifier: string,
          orderIdentifier: string,
          webServiceUrl: string,
          authenticationToken: string
        ) => void
      ) => {
        completion('type', 'order', 'https://example.com', 'token');
      }
    );
    await createPaymentSheet(client(), {
      ...ready,
      applePay: { setOrderTracking },
      customPaymentMethodConfiguration: { confirmCustomPaymentMethodCallback },
    });
    DeviceEventEmitter.emit('onCustomPaymentMethodConfirmHandlerCallback', {
      customPaymentMethod: { id: 'cpmt_1' },
      billingDetails: { name: 'Ada' },
    });
    DeviceEventEmitter.emit('onOrderTrackingCallback');
    await settled();
    expect(confirmCustomPaymentMethodCallback).toHaveBeenCalledWith(
      { id: 'cpmt_1' },
      { name: 'Ada' },
      expect.any(Function)
    );
    expect(native.customPaymentMethodResultCallback).toHaveBeenCalledWith({
      status: 'completed',
    });
    expect(native.configureOrderTracking).toHaveBeenCalledWith(
      'type',
      'order',
      'https://example.com',
      'token'
    );
    expect(setOrderTracking).toHaveBeenCalledWith(expect.any(Function));
  });

  it('passes null billing details for a custom payment method', async () => {
    const confirmCustomPaymentMethodCallback = jest.fn();
    await createPaymentSheet(client(), {
      ...ready,
      customPaymentMethodConfiguration: { confirmCustomPaymentMethodCallback },
    });
    DeviceEventEmitter.emit('onCustomPaymentMethodConfirmHandlerCallback', {});
    expect(confirmCustomPaymentMethodCallback).toHaveBeenCalledWith(
      {},
      null,
      expect.any(Function)
    );
  });
});

describe('resetPaymentSheetCustomer', () => {
  it('clears native customer state', async () => {
    await resetPaymentSheetCustomer();
    expect(native.resetPaymentSheetCustomer).toHaveBeenCalledWith();
  });

  it('ignores an empty result and throws a native error', async () => {
    native.resetPaymentSheetCustomer.mockResolvedValueOnce({});
    await resetPaymentSheetCustomer();
    native.resetPaymentSheetCustomer.mockResolvedValueOnce(1);
    await resetPaymentSheetCustomer();
    native.resetPaymentSheetCustomer.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'reset failed' },
    });
    await expect(resetPaymentSheetCustomer()).rejects.toMatchObject({
      code: 'Failed',
      message: 'reset failed',
    });
  });
});
