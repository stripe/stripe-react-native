import { Platform, TurboModuleRegistry } from 'react-native';
import {
  CanceledError,
  FailedError,
  createStripeClient,
  resolveClientArgs,
  type StripeClient,
} from '@stripe/react-native-core';
import {
  PlatformPay,
  createPlatformPay,
  createPlatformPayPaymentMethod,
} from '../src';
import type { ConfirmHandler, CreatePlatformPayOptions } from '../src';

const getEnforcing = TurboModuleRegistry.getEnforcing.bind(TurboModuleRegistry);

const native = {
  isPlatformPaySupported: jest.fn(),
  createPlatformPayPaymentMethod: jest.fn(),
  updatePlatformPaySheet: jest.fn(),
  dismissPlatformPay: jest.fn(),
  openApplePaySetup: jest.fn(),
  confirmPayment: jest.fn(),
  confirmSetupIntent: jest.fn(),
  handleNextAction: jest.fn(),
  handleNextActionForSetup: jest.fn(),
  addListener: jest.fn(),
  removeListeners: jest.fn(),
};

const cart: PlatformPay.CartSummaryItem[] = [
  {
    paymentType: PlatformPay.PaymentType.Immediate,
    label: 'Example Ltd.',
    amount: '10.99',
  },
];
const shipping: PlatformPay.ShippingMethod[] = [
  { label: 'Ground', amount: '0.00', identifier: 'ground' },
];
const apple: PlatformPay.ApplePayBaseParams &
  PlatformPay.ApplePayConfirmParams = {
  merchantCountryCode: 'US',
  currencyCode: 'USD',
  cartItems: cart,
  shippingMethods: shipping,
};
const google = {
  testEnv: true,
  merchantCountryCode: 'US',
  currencyCode: 'USD',
  merchantName: 'Example Ltd.',
  existingPaymentMethodRequired: true,
};
const paymentMethod = { id: 'pm_wallet' };
const shippingContact = {
  name: { givenName: 'Ada' },
  postalAddress: { postalCode: '94111' },
};

function client(): StripeClient {
  return createStripeClient({ publishableKey: 'pk_test_platform_pay' });
}

const paymentIntent: NonNullable<CreatePlatformPayOptions['intent']> = {
  mode: {
    type: 'payment',
    amount: 1099,
    currencyCode: 'USD',
    captureMethod: 'Automatic',
  },
  onConfirm: async () => ({ clientSecret: 'pi_intent_secret' }),
};

function intentOptions(
  intent: CreatePlatformPayOptions['intent']
): CreatePlatformPayOptions {
  return { intent, applePay: apple, googlePay: google };
}

beforeEach(() => {
  Platform.OS = 'android';
  Object.values(native).forEach((method) => method.mockReset());
  native.isPlatformPaySupported.mockResolvedValue(true);
  native.createPlatformPayPaymentMethod.mockResolvedValue({ paymentMethod });
  native.updatePlatformPaySheet.mockResolvedValue([]);
  native.dismissPlatformPay.mockResolvedValue(false);
  native.openApplePaySetup.mockResolvedValue([]);
  native.confirmPayment.mockResolvedValue({ paymentIntent: { id: 'pi' } });
  native.confirmSetupIntent.mockResolvedValue({ setupIntent: { id: 'seti' } });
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

describe('createPlatformPay', () => {
  it('checks support with the Google Pay flags', async () => {
    const stripe = client();
    const platformPay = await createPlatformPay(stripe, {
      intent: paymentIntent,
      applePay: apple,
      googlePay: google,
    });
    expect(platformPay.status).toBe('ready');
    await expect(platformPay.isSupported()).resolves.toBe(true);
    expect(native.isPlatformPaySupported).toHaveBeenCalledWith({
      googlePay: { testEnv: true, existingPaymentMethodRequired: true },
    });
  });

  it('checks Apple Pay support without Google Pay params', async () => {
    Platform.OS = 'ios';
    const platformPay = await createPlatformPay(client(), {
      intent: paymentIntent,
      applePay: apple,
      googlePay: { ...google, existingPaymentMethodRequired: undefined },
    });
    await expect(platformPay.isSupported()).resolves.toBe(true);
    expect(native.isPlatformPaySupported).toHaveBeenCalledWith({});
  });

  it('omits an unset Google Pay existing-method flag', async () => {
    const platformPay = await createPlatformPay(client(), {
      intent: paymentIntent,
      googlePay: {
        testEnv: false,
        merchantCountryCode: 'US',
        currencyCode: 'USD',
      },
    });
    await platformPay.isSupported();
    expect(native.isPlatformPaySupported).toHaveBeenCalledWith({
      googlePay: { testEnv: false },
    });
  });

  it('checks support with an empty payload when Android has no Google Pay config', async () => {
    const platformPay = await createPlatformPay(client(), {
      intent: paymentIntent,
      applePay: apple,
    });
    await platformPay.isSupported();
    expect(native.isPlatformPaySupported).toHaveBeenCalledWith({});
  });

  it('rejects a missing wallet and a missing intent without a native call', async () => {
    await expect(
      createPlatformPay(client(), {
        intent: paymentIntent,
      })
    ).rejects.toMatchObject({
      code: 'Failed',
      message: 'Platform Pay requires applePay or googlePay.',
    });
    await expect(
      createPlatformPay(client(), {
        applePay: apple,
      } as CreatePlatformPayOptions)
    ).rejects.toMatchObject({
      code: 'Failed',
      message: 'Platform Pay requires an intent.',
    });
    expect(native.createPlatformPayPaymentMethod).not.toHaveBeenCalled();
    expect(native.confirmPayment).not.toHaveBeenCalled();
    expect(native.isPlatformPaySupported).not.toHaveBeenCalled();
  });

  it('rejects both confirm handlers, a confirmation token handler, and an intent with no handler', async () => {
    await expect(
      createPlatformPay(
        client(),
        intentOptions({
          mode: {
            type: 'payment',
            amount: 100,
            currencyCode: 'usd',
            captureMethod: 'Automatic',
          },
          confirmHandler: jest.fn(),
          confirmationTokenConfirmHandler: jest.fn(),
        })
      )
    ).rejects.toMatchObject({
      code: 'Failed',
      message:
        'You must provide either `confirmHandler` or `confirmationTokenConfirmHandler`, but not both',
    });
    await expect(
      createPlatformPay(
        client(),
        intentOptions({
          mode: {
            type: 'payment',
            amount: 100,
            currencyCode: 'usd',
            captureMethod: 'Automatic',
          },
          confirmationTokenConfirmHandler: jest.fn(),
        })
      )
    ).rejects.toMatchObject({
      message: 'Platform Pay does not support confirmationTokenConfirmHandler.',
    });
    await expect(
      createPlatformPay(
        client(),
        intentOptions({
          mode: {
            type: 'setup',
            currencyCode: 'usd',
            setupFutureUsage: 'OffSession',
          },
        })
      )
    ).rejects.toMatchObject({
      message: 'Platform Pay intent requires onConfirm or confirmHandler.',
    });
  });

  it('maps confirm results after the wallet authorizes', async () => {
    const stripe = client();
    const platformPay = await createPlatformPay(stripe, {
      intent: paymentIntent,
      applePay: apple,
      googlePay: google,
    });
    await expect(platformPay.present()).resolves.toEqual({
      status: 'completed',
    });
    expect(native.createPlatformPayPaymentMethod).toHaveBeenCalledWith(
      { applePay: apple, googlePay: { ...google, amount: 1099 } },
      false,
      resolveClientArgs(stripe)
    );
    expect(platformPay.status).toBe('ready');

    native.confirmPayment.mockResolvedValueOnce({
      error: { code: 'Canceled', message: 'The payment has been canceled' },
    });
    await expect(platformPay.present({})).resolves.toEqual({
      status: 'canceled',
    });

    native.confirmPayment.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'Card declined' },
    });
    await expect(platformPay.present()).resolves.toEqual({
      status: 'failed',
      error: expect.objectContaining({
        code: 'Failed',
        message: 'Card declined',
      }),
    });

    native.confirmPayment.mockResolvedValueOnce(null);
    await expect(platformPay.present()).resolves.toEqual({
      status: 'completed',
    });
    native.confirmPayment.mockResolvedValueOnce([]);
    await expect(platformPay.present()).resolves.toEqual({
      status: 'completed',
    });
    native.confirmPayment.mockResolvedValueOnce('nope');
    await expect(platformPay.present()).resolves.toEqual({
      status: 'completed',
    });
    native.confirmPayment.mockResolvedValueOnce({ error: null });
    await expect(platformPay.present()).resolves.toEqual({
      status: 'completed',
    });
    native.confirmPayment.mockRejectedValueOnce(new Error('network'));
    await expect(platformPay.present()).resolves.toEqual({
      status: 'failed',
      error: expect.objectContaining({ code: 'Failed', message: 'network' }),
    });
    native.confirmPayment.mockRejectedValueOnce('down');
    await expect(platformPay.present()).resolves.toEqual({
      status: 'failed',
      error: expect.objectContaining({ code: 'Failed', message: 'down' }),
    });
    native.confirmPayment.mockRejectedValueOnce(
      new CanceledError('The payment has been canceled')
    );
    await expect(platformPay.present()).resolves.toEqual({
      status: 'canceled',
    });
  });

  it('merges present-time wallet overrides', async () => {
    Platform.OS = 'ios';
    const platformPay = await createPlatformPay(client(), {
      intent: paymentIntent,
      applePay: apple,
    });
    const addedGoogle = {
      testEnv: false,
      merchantCountryCode: 'CA',
      currencyCode: 'CAD',
    };
    await platformPay.present({
      applePay: { merchantCountryCode: 'CA' },
      googlePay: addedGoogle,
    });
    expect(native.createPlatformPayPaymentMethod).toHaveBeenCalledWith(
      {
        applePay: { ...apple, merchantCountryCode: 'CA' },
        googlePay: { ...addedGoogle, amount: 1099, currencyCode: 'USD' },
        rejectClientMismatch: true,
      },
      false,
      resolveClientArgs(client())
    );
  });

  it('fails present when the platform wallet config is missing', async () => {
    const androidPay = await createPlatformPay(client(), {
      intent: paymentIntent,
      applePay: apple,
    });
    await expect(androidPay.present()).resolves.toEqual({
      status: 'failed',
      error: expect.objectContaining({
        code: 'Failed',
        message: 'You must provide the `googlePay` parameter.',
      }),
    });
    expect(native.createPlatformPayPaymentMethod).not.toHaveBeenCalled();
    expect(androidPay.status).toBe('ready');

    Platform.OS = 'ios';
    const iosPay = await createPlatformPay(client(), {
      intent: paymentIntent,
      googlePay: google,
    });
    await expect(iosPay.present({ applePay: undefined })).resolves.toEqual({
      status: 'failed',
      error: expect.objectContaining({
        message: 'You must provide the `applePay` parameter.',
      }),
    });
    expect(native.createPlatformPayPaymentMethod).not.toHaveBeenCalled();
  });

  it('confirms the PaymentMethod returned after wallet authorization', async () => {
    const onConfirm = jest.fn(async () => ({
      clientSecret: 'pi_deferred_secret',
    }));
    const platformPay = await createPlatformPay(
      client(),
      intentOptions({
        mode: {
          type: 'payment',
          amount: 0,
          currencyCode: 'USD',
          captureMethod: 'Automatic',
        },
        onConfirm,
      })
    );
    await expect(platformPay.present()).resolves.toEqual({
      status: 'completed',
    });
    expect(native.createPlatformPayPaymentMethod).toHaveBeenCalledWith(
      { applePay: apple, googlePay: { ...google, amount: 0 } },
      false,
      resolveClientArgs(client())
    );
    expect(onConfirm).toHaveBeenCalledWith({
      type: 'paymentMethod',
      paymentMethod,
      shouldSavePaymentMethod: false,
    });
    expect(native.confirmPayment).toHaveBeenCalledWith(
      'pi_deferred_secret',
      {
        paymentMethodType: 'Card',
        paymentMethodData: { paymentMethodId: 'pm_wallet' },
      },
      {},
      resolveClientArgs(client())
    );
  });

  it('confirms a SetupIntent for a setup mode', async () => {
    const onConfirm = jest.fn(async () => ({
      clientSecret: 'seti_deferred_secret',
    }));
    const platformPay = await createPlatformPay(
      client(),
      intentOptions({
        mode: {
          type: 'setup',
          currencyCode: 'USD',
          setupFutureUsage: 'OffSession',
          amount: 1099,
        } as unknown as NonNullable<CreatePlatformPayOptions['intent']>['mode'],
        onConfirm,
      })
    );
    await expect(platformPay.present()).resolves.toEqual({
      status: 'completed',
    });
    expect(native.confirmSetupIntent).toHaveBeenCalledWith(
      'seti_deferred_secret',
      {
        paymentMethodType: 'Card',
        paymentMethodData: { paymentMethodId: 'pm_wallet' },
      },
      {},
      resolveClientArgs(client())
    );
    expect(native.confirmPayment).not.toHaveBeenCalled();
    expect(native.handleNextActionForSetup).not.toHaveBeenCalled();
    expect(native.createPlatformPayPaymentMethod).toHaveBeenCalledWith(
      { applePay: apple, googlePay: google },
      false,
      resolveClientArgs(client())
    );
  });

  it('handles the next action when a PaymentIntent requires action', async () => {
    const stripe = client();
    native.confirmPayment.mockResolvedValueOnce({
      paymentIntent: { id: 'pi_next', status: 'RequiresAction' },
    });
    native.handleNextAction.mockResolvedValueOnce({
      paymentIntent: { id: 'pi_next', status: 'Succeeded' },
    });
    const platformPay = await createPlatformPay(stripe, {
      ...intentOptions({
        mode: {
          type: 'payment',
          amount: 1099,
          currencyCode: 'USD',
          captureMethod: 'Automatic',
        },
        onConfirm: async () => ({ clientSecret: 'pi_next_secret' }),
      }),
      returnURL: 'app://return',
    });
    await expect(platformPay.present()).resolves.toEqual({
      status: 'completed',
    });
    expect(native.confirmPayment).toHaveBeenCalledWith(
      'pi_next_secret',
      {
        paymentMethodType: 'Card',
        paymentMethodData: { paymentMethodId: 'pm_wallet' },
      },
      { returnURL: 'app://return' },
      resolveClientArgs(stripe)
    );
    expect(native.handleNextAction).toHaveBeenCalledWith(
      'pi_next_secret',
      'app://return',
      resolveClientArgs(stripe)
    );
  });

  it('handles the next action when a SetupIntent requires action', async () => {
    const stripe = client();
    native.confirmSetupIntent.mockResolvedValueOnce({
      setupIntent: { id: 'seti_next', status: 'RequiresAction' },
    });
    native.handleNextActionForSetup.mockResolvedValueOnce({
      setupIntent: { id: 'seti_next', status: 'Succeeded' },
    });
    const platformPay = await createPlatformPay(stripe, {
      ...intentOptions({
        mode: {
          type: 'setup',
          currencyCode: 'USD',
          setupFutureUsage: 'OffSession',
        },
        onConfirm: async () => ({ clientSecret: 'seti_next_secret' }),
      }),
      returnURL: 'app://return',
    });
    await expect(platformPay.present()).resolves.toEqual({
      status: 'completed',
    });
    expect(native.handleNextActionForSetup).toHaveBeenCalledWith(
      'seti_next_secret',
      'app://return',
      resolveClientArgs(stripe)
    );
    expect(native.handleNextAction).not.toHaveBeenCalled();
  });

  it('does not handle the next action when the PaymentIntent succeeded', async () => {
    native.confirmPayment.mockResolvedValueOnce({
      paymentIntent: { id: 'pi_done', status: 'Succeeded' },
    });
    const platformPay = await createPlatformPay(
      client(),
      intentOptions({
        mode: {
          type: 'payment',
          amount: 1099,
          currencyCode: 'USD',
          captureMethod: 'Automatic',
        },
        onConfirm: async () => ({ clientSecret: 'pi_done_secret' }),
      })
    );
    await expect(platformPay.present()).resolves.toEqual({
      status: 'completed',
    });
    expect(native.confirmPayment).toHaveBeenCalledWith(
      'pi_done_secret',
      expect.any(Object),
      {},
      resolveClientArgs(client())
    );
    expect(native.handleNextAction).not.toHaveBeenCalled();
  });

  it('fails with client_mismatch before Apple Pay is presented', async () => {
    Platform.OS = 'ios';
    const mismatch = {
      code: 'Failed',
      message: 'client mismatch',
      stripeErrorCode: 'client_mismatch',
    };
    native.createPlatformPayPaymentMethod.mockResolvedValueOnce({
      error: mismatch,
    });
    const onConfirm = jest.fn(async () => ({
      clientSecret: 'pi_mismatch_secret',
    }));
    const confirming = await createPlatformPay(
      client(),
      intentOptions({
        mode: {
          type: 'payment',
          amount: 1099,
          currencyCode: 'USD',
          captureMethod: 'Automatic',
        },
        onConfirm,
      })
    );
    await expect(confirming.present()).resolves.toEqual({
      status: 'failed',
      error: expect.objectContaining({
        code: 'Failed',
        stripeErrorCode: 'client_mismatch',
      }),
    });
    expect(native.createPlatformPayPaymentMethod).toHaveBeenCalledTimes(1);
    expect(native.createPlatformPayPaymentMethod).toHaveBeenCalledWith(
      expect.objectContaining({ rejectClientMismatch: true }),
      false,
      resolveClientArgs(client())
    );
    expect(onConfirm).not.toHaveBeenCalled();
    expect(native.confirmPayment).not.toHaveBeenCalled();
    expect(native.handleNextAction).not.toHaveBeenCalled();
  });

  it('passes the PaymentIntent amount into Google Pay', async () => {
    const stripe = client();
    const platformPay = await createPlatformPay(stripe, {
      intent: paymentIntent,
      googlePay: { ...google, amount: 1 },
    });
    await platformPay.present();
    expect(native.createPlatformPayPaymentMethod).toHaveBeenCalledWith(
      { googlePay: { ...google, amount: 1099 } },
      false,
      resolveClientArgs(stripe)
    );

    Platform.OS = 'ios';
    native.createPlatformPayPaymentMethod.mockClear();
    const appleOnly = await createPlatformPay(stripe, {
      intent: paymentIntent,
      applePay: apple,
    });
    await appleOnly.present();
    expect(native.createPlatformPayPaymentMethod).toHaveBeenCalledWith(
      { applePay: apple, rejectClientMismatch: true },
      false,
      resolveClientArgs(stripe)
    );
  });

  it('copies the PaymentIntent currency onto Google Pay', async () => {
    const stripe = client();
    const platformPay = await createPlatformPay(stripe, {
      intent: {
        mode: {
          type: 'payment',
          amount: 1099,
          currencyCode: 'EUR',
          captureMethod: 'Automatic',
        },
        onConfirm: async () => ({ clientSecret: 'pi_eur_secret' }),
      },
      googlePay: google,
    });
    await platformPay.present();
    expect(native.createPlatformPayPaymentMethod).toHaveBeenCalledWith(
      { googlePay: { ...google, amount: 1099, currencyCode: 'EUR' } },
      false,
      resolveClientArgs(stripe)
    );
  });

  it('throws a StripeError when Platform Pay is created with a null client', async () => {
    await expect(
      createPlatformPay(null as unknown as StripeClient, {
        intent: paymentIntent,
        googlePay: google,
      })
    ).rejects.toBeInstanceOf(FailedError);
    await expect(
      createPlatformPay(null as unknown as StripeClient, {
        intent: paymentIntent,
        googlePay: google,
      })
    ).rejects.toMatchObject({
      code: 'Failed',
      message: 'createPlatformPay requires a StripeClient.',
    });
    expect(native.isPlatformPaySupported).not.toHaveBeenCalled();
    expect(native.createPlatformPayPaymentMethod).not.toHaveBeenCalled();

    await expect(
      createPlatformPayPaymentMethod(null as unknown as StripeClient, {
        googlePay: google,
      })
    ).rejects.toMatchObject({
      code: 'Failed',
      message: 'createPlatformPayPaymentMethod requires a StripeClient.',
    });
    expect(native.createPlatformPayPaymentMethod).not.toHaveBeenCalled();
  });

  it('uses confirmHandler and maps a handler error, an empty secret, and a thrown cancel', async () => {
    const confirmHandler: jest.MockedFunction<ConfirmHandler> = jest.fn(
      (_paymentMethod, _shouldSave, callback) => {
        callback({ clientSecret: 'pi_from_handler' });
      }
    );
    const platformPay = await createPlatformPay(
      client(),
      intentOptions({
        mode: {
          type: 'payment',
          amount: 1099,
          currencyCode: 'USD',
          captureMethod: 'Automatic',
        },
        confirmHandler,
      })
    );
    await expect(platformPay.present()).resolves.toEqual({
      status: 'completed',
    });
    expect(confirmHandler).toHaveBeenCalledWith(
      paymentMethod,
      false,
      expect.any(Function)
    );
    expect(native.confirmPayment).toHaveBeenCalledWith(
      'pi_from_handler',
      expect.objectContaining({
        paymentMethodData: { paymentMethodId: 'pm_wallet' },
      }),
      {},
      resolveClientArgs(client())
    );

    confirmHandler.mockImplementation((_pm, _save, callback) => {
      callback({
        error: { code: 'Failed', message: 'Server refused' },
      });
    });
    await expect(platformPay.present()).resolves.toEqual({
      status: 'failed',
      error: expect.objectContaining({ message: 'Server refused' }),
    });

    confirmHandler.mockImplementation((_pm, _save, callback) => {
      callback({
        error: { code: 'Failed', message: '' },
      });
    });
    await expect(platformPay.present()).resolves.toEqual({
      status: 'failed',
      error: expect.objectContaining({ message: 'Missing client secret' }),
    });

    confirmHandler.mockImplementation((_pm, _save, callback) => {
      callback({} as never);
    });
    await expect(platformPay.present()).resolves.toEqual({
      status: 'failed',
      error: expect.objectContaining({ message: 'Missing client secret' }),
    });

    confirmHandler.mockImplementation((_pm, _save, callback) => {
      callback(undefined as never);
    });
    await expect(platformPay.present()).resolves.toEqual({
      status: 'failed',
      error: expect.objectContaining({ message: 'Missing client secret' }),
    });

    const throwing = await createPlatformPay(
      client(),
      intentOptions({
        mode: {
          type: 'payment',
          amount: 1099,
          currencyCode: 'USD',
          captureMethod: 'Automatic',
        },
        onConfirm: async () => {
          throw new CanceledError('stopped');
        },
      })
    );
    await expect(throwing.present()).resolves.toEqual({ status: 'canceled' });

    const empty = await createPlatformPay(
      client(),
      intentOptions({
        mode: {
          type: 'payment',
          amount: 1099,
          currencyCode: 'USD',
          captureMethod: 'Automatic',
        },
        onConfirm: async () => ({ clientSecret: '' }),
      })
    );
    await expect(empty.present()).resolves.toEqual({
      status: 'failed',
      error: expect.objectContaining({ message: 'Missing client secret' }),
    });

    const missing = await createPlatformPay(
      client(),
      intentOptions({
        mode: {
          type: 'payment',
          amount: 1099,
          currencyCode: 'USD',
          captureMethod: 'Automatic',
        },
        onConfirm: async () => undefined as never,
      })
    );
    await expect(missing.present()).resolves.toEqual({
      status: 'failed',
      error: expect.objectContaining({ message: 'Missing client secret' }),
    });
  });

  it('maps wallet creation failures and a PaymentMethod without an id', async () => {
    const onConfirm = jest.fn(async () => ({ clientSecret: 'pi_secret' }));
    const platformPay = await createPlatformPay(
      client(),
      intentOptions({
        mode: {
          type: 'payment',
          amount: 1099,
          currencyCode: 'USD',
          captureMethod: 'Automatic',
        },
        onConfirm,
      })
    );
    native.createPlatformPayPaymentMethod.mockResolvedValueOnce({
      error: { code: 'Canceled', message: 'Google Pay has been canceled' },
    });
    await expect(platformPay.present()).resolves.toEqual({
      status: 'canceled',
    });
    expect(onConfirm).not.toHaveBeenCalled();

    native.createPlatformPayPaymentMethod.mockResolvedValueOnce({
      error: {
        code: 'Failed',
        message: 'You must provide the `googlePay` parameter.',
      },
    });
    await expect(platformPay.present()).resolves.toEqual({
      status: 'failed',
      error: expect.objectContaining({
        message: 'You must provide the `googlePay` parameter.',
      }),
    });

    native.createPlatformPayPaymentMethod.mockResolvedValueOnce({});
    await expect(platformPay.present()).resolves.toEqual({
      status: 'failed',
      error: expect.objectContaining({ message: 'Missing PaymentMethod' }),
    });
    native.createPlatformPayPaymentMethod.mockResolvedValueOnce({
      paymentMethod: null,
    });
    await expect(platformPay.present()).resolves.toEqual({
      status: 'failed',
      error: expect.objectContaining({ message: 'Missing PaymentMethod' }),
    });
    native.createPlatformPayPaymentMethod.mockResolvedValueOnce({
      paymentMethod: 'pm',
    });
    await expect(platformPay.present()).resolves.toEqual({
      status: 'failed',
      error: expect.objectContaining({ message: 'Missing PaymentMethod' }),
    });
    native.createPlatformPayPaymentMethod.mockResolvedValueOnce(null);
    await expect(platformPay.present()).resolves.toEqual({
      status: 'failed',
      error: expect.objectContaining({ message: 'Missing PaymentMethod' }),
    });
    native.createPlatformPayPaymentMethod.mockResolvedValueOnce({
      paymentMethod: { id: '' },
    });
    await expect(platformPay.present()).resolves.toEqual({
      status: 'failed',
      error: expect.objectContaining({ message: 'Missing PaymentMethod' }),
    });
    native.createPlatformPayPaymentMethod.mockResolvedValueOnce({
      paymentMethod: { id: 12 },
    });
    await expect(platformPay.present()).resolves.toEqual({
      status: 'failed',
      error: expect.objectContaining({ message: 'Missing PaymentMethod' }),
    });

    native.confirmPayment.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'Confirm failed' },
    });
    await expect(platformPay.present()).resolves.toEqual({
      status: 'failed',
      error: expect.objectContaining({ message: 'Confirm failed' }),
    });
  });

  it('rejects a second present while one is open and keeps destroyed after destroy', async () => {
    const platformPay = await createPlatformPay(client(), {
      intent: paymentIntent,
      googlePay: google,
    });
    let release: (value: unknown) => void = () => undefined;
    native.createPlatformPayPaymentMethod.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = resolve;
        })
    );
    const pending = platformPay.present();
    expect(platformPay.status).toBe('presenting');
    await expect(platformPay.present()).rejects.toMatchObject({
      code: 'Failed',
      message: 'A Google Pay request is already in progress.',
    });
    release({ paymentMethod: { id: 'pm_wallet' } });
    await expect(pending).resolves.toEqual({ status: 'completed' });
    expect(platformPay.status).toBe('ready');

    Platform.OS = 'ios';
    const iosPay = await createPlatformPay(client(), {
      intent: paymentIntent,
      applePay: apple,
    });
    native.createPlatformPayPaymentMethod.mockImplementation(async () => {
      await iosPay.destroy();
      return { paymentMethod: { id: 'pm_wallet' } };
    });
    await expect(iosPay.present()).resolves.toEqual({ status: 'completed' });
    expect(iosPay.status).toBe('destroyed');
    await expect(iosPay.present()).rejects.toMatchObject({
      message: 'This Platform Pay has been destroyed.',
    });
    await expect(iosPay.isSupported()).rejects.toMatchObject({
      message: 'This Platform Pay has been destroyed.',
    });
    await expect(iosPay.update({})).rejects.toMatchObject({
      message: 'This Platform Pay has been destroyed.',
    });
    await expect(iosPay.dismiss()).rejects.toMatchObject({
      message: 'This Platform Pay has been destroyed.',
    });
    await expect(iosPay.openSetup()).rejects.toMatchObject({
      message: 'This Platform Pay has been destroyed.',
    });
    await iosPay.destroy();
    expect(iosPay.status).toBe('destroyed');

    let overlap: (value: unknown) => void = () => undefined;
    native.createPlatformPayPaymentMethod.mockImplementation(
      () =>
        new Promise((resolve) => {
          overlap = resolve;
        })
    );
    const again = await createPlatformPay(client(), {
      intent: paymentIntent,
      applePay: apple,
    });
    const first = again.present();
    await expect(again.present()).rejects.toMatchObject({
      message: 'Apple Pay is already in progress',
    });
    overlap({ paymentMethod: { id: 'pm_wallet' } });
    await first;
  });

  it('updates, dismisses, and opens setup on iOS, and does nothing on Android', async () => {
    const androidPay = await createPlatformPay(client(), {
      intent: paymentIntent,
      applePay: { ...apple, shippingMethods: undefined },
      googlePay: google,
    });
    await expect(
      androidPay.update({ cartItems: cart, shippingMethods: shipping })
    ).resolves.toBeUndefined();
    await expect(androidPay.dismiss()).resolves.toBeUndefined();
    await expect(androidPay.openSetup()).resolves.toBeUndefined();
    expect(native.updatePlatformPaySheet).not.toHaveBeenCalled();
    expect(native.dismissPlatformPay).not.toHaveBeenCalled();
    expect(native.openApplePaySetup).not.toHaveBeenCalled();

    Platform.OS = 'ios';
    const iosPay = await createPlatformPay(client(), {
      intent: paymentIntent,
      applePay: apple,
    });
    await iosPay.update({});
    expect(native.updatePlatformPaySheet).toHaveBeenCalledWith(
      cart,
      shipping,
      []
    );
    const replacement: PlatformPay.CartSummaryItem[] = [
      {
        paymentType: PlatformPay.PaymentType.Immediate,
        label: 'Replacement',
        amount: '2.00',
      },
    ];
    const nextShipping = [{ label: 'Air', amount: '5.00', identifier: 'air' }];
    await iosPay.update({
      cartItems: replacement,
      shippingMethods: nextShipping,
    });
    expect(native.updatePlatformPaySheet).toHaveBeenLastCalledWith(
      replacement,
      nextShipping,
      []
    );
    native.updatePlatformPaySheet.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'No Apple Pay callback is waiting' },
    });
    await expect(
      iosPay.update({
        cartItems: [
          {
            paymentType: PlatformPay.PaymentType.Immediate,
            label: 'Ignored',
            amount: '9.00',
          },
        ] as PlatformPay.CartSummaryItem[],
      })
    ).rejects.toMatchObject({
      code: 'Failed',
      message: 'No Apple Pay callback is waiting',
    });
    await iosPay.update({});
    expect(native.updatePlatformPaySheet).toHaveBeenLastCalledWith(
      replacement,
      nextShipping,
      []
    );

    const bare = await createPlatformPay(client(), {
      intent: paymentIntent,
      applePay: {
        merchantCountryCode: 'US',
        currencyCode: 'USD',
        cartItems: undefined as never,
      },
    });
    await bare.update({});
    expect(native.updatePlatformPaySheet).toHaveBeenLastCalledWith([], [], []);

    await expect(iosPay.dismiss()).resolves.toBeUndefined();
    expect(native.dismissPlatformPay).toHaveBeenCalledWith();
    await expect(iosPay.openSetup()).resolves.toBeUndefined();
    expect(native.openApplePaySetup).toHaveBeenCalledWith();
  });
});

describe('createPlatformPayPaymentMethod', () => {
  it('returns the PaymentMethod and shipping contact', async () => {
    const stripe = client();
    native.createPlatformPayPaymentMethod.mockResolvedValue({
      paymentMethod,
      shippingContact,
    });
    await expect(
      createPlatformPayPaymentMethod(stripe, {
        applePay: apple,
        googlePay: google,
      })
    ).resolves.toEqual({ paymentMethod, shippingContact });
    expect(native.createPlatformPayPaymentMethod).toHaveBeenCalledWith(
      { applePay: apple, googlePay: google },
      false,
      resolveClientArgs(stripe)
    );
  });

  it('returns the PaymentMethod without a shipping contact', async () => {
    native.createPlatformPayPaymentMethod.mockResolvedValueOnce({
      paymentMethod,
    });
    await expect(
      createPlatformPayPaymentMethod(client(), { googlePay: google })
    ).resolves.toEqual({ paymentMethod });
    native.createPlatformPayPaymentMethod.mockResolvedValueOnce({
      paymentMethod,
      shippingContact: null,
    });
    await expect(
      createPlatformPayPaymentMethod(client(), { googlePay: google })
    ).resolves.toEqual({ paymentMethod });
    native.createPlatformPayPaymentMethod.mockResolvedValueOnce({
      paymentMethod,
      shippingContact: 'home',
    });
    await expect(
      createPlatformPayPaymentMethod(client(), { googlePay: google })
    ).resolves.toEqual({ paymentMethod });
  });

  it('throws the native error, including a shopper cancel', async () => {
    native.createPlatformPayPaymentMethod.mockResolvedValue({
      error: { code: 'Canceled', message: 'Google Pay has been canceled' },
    });
    await expect(
      createPlatformPayPaymentMethod(client(), { googlePay: google })
    ).rejects.toBeInstanceOf(CanceledError);
    await expect(
      createPlatformPayPaymentMethod(client(), { googlePay: google })
    ).rejects.toMatchObject({
      code: 'Canceled',
      message: 'Google Pay has been canceled',
    });

    native.createPlatformPayPaymentMethod.mockResolvedValueOnce({
      error: {
        code: 'Failed',
        message: 'You must provide the `googlePay` parameter.',
      },
    });
    await expect(
      createPlatformPayPaymentMethod(client(), { applePay: apple })
    ).rejects.toMatchObject({
      code: 'Failed',
      message: 'You must provide the `googlePay` parameter.',
    });
  });

  it('throws when the PaymentMethod is missing or the native call rejects', async () => {
    native.createPlatformPayPaymentMethod.mockResolvedValueOnce(null);
    await expect(
      createPlatformPayPaymentMethod(client(), { googlePay: google })
    ).rejects.toMatchObject({ message: 'Missing PaymentMethod' });
    native.createPlatformPayPaymentMethod.mockResolvedValueOnce({});
    await expect(
      createPlatformPayPaymentMethod(client(), { googlePay: google })
    ).rejects.toMatchObject({ message: 'Missing PaymentMethod' });
    native.createPlatformPayPaymentMethod.mockResolvedValueOnce({
      paymentMethod: null,
    });
    await expect(
      createPlatformPayPaymentMethod(client(), { googlePay: google })
    ).rejects.toMatchObject({ message: 'Missing PaymentMethod' });
    native.createPlatformPayPaymentMethod.mockResolvedValueOnce('nope');
    await expect(
      createPlatformPayPaymentMethod(client(), { googlePay: google })
    ).rejects.toMatchObject({ message: 'Missing PaymentMethod' });
    native.createPlatformPayPaymentMethod.mockRejectedValueOnce(
      new Error('bridge')
    );
    await expect(
      createPlatformPayPaymentMethod(client(), { googlePay: google })
    ).rejects.toMatchObject({ code: 'Failed', message: 'bridge' });
  });
});
