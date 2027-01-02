import { Platform, TurboModuleRegistry } from 'react-native';
import {
  FailedError,
  createStripeClient,
  resolveClientArgs,
  type StripeClient,
} from '@stripe/react-native-core';
import { PaymentSheet } from '@stripe/stripe-react-native';
import { createPlatformPay, createPlatformPayPaymentMethod } from '../src';
import type { CreatePlatformPayOptions } from '../src';

const getEnforcing = TurboModuleRegistry.getEnforcing.bind(TurboModuleRegistry);

type Handler = (event: Record<string, unknown>) => void;

const listeners: Record<string, Handler[]> = {
  onPlatformPayConfirmHandlerCallback: [],
  onPlatformPayShippingContactSelected: [],
  onPlatformPayShippingMethodSelected: [],
  onPlatformPayCouponCodeEntered: [],
  onPlatformPayOrderTracking: [],
};

function emitter(name: keyof typeof listeners) {
  return (handler: Handler) => {
    listeners[name].push(handler);
    return {
      remove() {
        listeners[name] = listeners[name].filter((item) => item !== handler);
      },
    };
  };
}

const native = {
  isPlatformPaySupported: jest.fn(),
  presentPlatformPay: jest.fn(),
  createPlatformPayPaymentMethod: jest.fn(),
  confirmPayment: jest.fn(),
  confirmSetupIntent: jest.fn(),
  retrievePaymentIntent: jest.fn(),
  retrieveSetupIntent: jest.fn(),
  dismissPlatformPay: jest.fn(),
  openApplePaySetup: jest.fn(),
  platformPayIntentCreationCallback: jest.fn(),
  platformPaySheetUpdateCallback: jest.fn(),
  configureOrderTracking: jest.fn(),
  onPlatformPayConfirmHandlerCallback: emitter(
    'onPlatformPayConfirmHandlerCallback'
  ),
  onPlatformPayShippingContactSelected: emitter(
    'onPlatformPayShippingContactSelected'
  ),
  onPlatformPayShippingMethodSelected: emitter(
    'onPlatformPayShippingMethodSelected'
  ),
  onPlatformPayCouponCodeEntered: emitter('onPlatformPayCouponCodeEntered'),
  onPlatformPayOrderTracking: emitter('onPlatformPayOrderTracking'),
};

function client(): StripeClient {
  return createStripeClient({ publishableKey: 'pk_test_platform_pay' });
}

const paymentMethod = { id: 'pm_wallet' };

const options: CreatePlatformPayOptions = {
  intent: {
    mode: {
      type: 'payment',
      amount: 1099,
      currencyCode: 'USD',
      captureMethod: 'Automatic' as PaymentSheet.CaptureMethod,
    },
    onConfirm: async () => ({ clientSecret: 'pi_secret' }),
  },
  applePay: {
    merchantCountryCode: 'US',
    currencyCode: 'USD',
    cartItems: [
      {
        label: 'Example, Inc.',
        amount: '10.99',
        paymentType: 'Immediate' as never,
      },
    ],
  },
  googlePay: {
    testEnv: true,
    merchantCountryCode: 'US',
    currencyCode: 'USD',
  },
};

function emit(name: keyof typeof listeners, event: Record<string, unknown>) {
  listeners[name].forEach((handler) => handler(event));
}

beforeEach(() => {
  Object.values(native).forEach((value) => {
    if (typeof value === 'function' && 'mockReset' in value) {
      (value as jest.Mock).mockReset();
    }
  });
  native.isPlatformPaySupported.mockResolvedValue(true);
  native.presentPlatformPay.mockResolvedValue({});
  native.createPlatformPayPaymentMethod.mockResolvedValue({ paymentMethod });
  native.confirmPayment.mockResolvedValue({
    paymentIntent: { status: 'Succeeded' },
  });
  native.confirmSetupIntent.mockResolvedValue({
    setupIntent: { status: 'Succeeded' },
  });
  native.retrievePaymentIntent.mockResolvedValue({
    paymentIntent: { status: 'RequiresConfirmation' },
  });
  native.retrieveSetupIntent.mockResolvedValue({
    setupIntent: { status: 'RequiresConfirmation' },
  });
  native.dismissPlatformPay.mockResolvedValue(true);
  native.openApplePaySetup.mockResolvedValue(undefined);
  native.platformPayIntentCreationCallback.mockResolvedValue(undefined);
  native.platformPaySheetUpdateCallback.mockResolvedValue(undefined);
  native.configureOrderTracking.mockResolvedValue(undefined);
  (Object.keys(listeners) as Array<keyof typeof listeners>).forEach((name) => {
    listeners[name] = [];
  });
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
  it('requires a client, an intent, onConfirm, and a wallet', async () => {
    await expect(
      createPlatformPay(null as unknown as StripeClient, options)
    ).rejects.toBeInstanceOf(FailedError);
    await expect(
      createPlatformPay(client(), {
        ...options,
        intent: undefined as never,
      })
    ).rejects.toMatchObject({ message: 'Platform Pay requires an intent.' });
    await expect(
      createPlatformPay(client(), {
        ...options,
        intent: { mode: options.intent.mode } as never,
      })
    ).rejects.toMatchObject({
      message: 'Platform Pay intent requires onConfirm.',
    });
    await expect(
      createPlatformPay(client(), {
        ...options,
        intent: {
          ...options.intent,
          confirmWith: 'confirmationToken',
        } as never,
      })
    ).rejects.toMatchObject({
      message:
        'Platform Pay does not accept confirmWith. onConfirm receives a payment method.',
    });
    await expect(
      createPlatformPay(client(), {
        intent: options.intent,
      })
    ).rejects.toMatchObject({
      message: 'Platform Pay requires applePay or googlePay.',
    });
  });

  it('presents iOS with the client and answers onConfirm from the typed event', async () => {
    Platform.OS = 'ios';
    const stripe = client();
    const onConfirm = jest.fn(async () => ({ clientSecret: 'pi_from_js' }));
    const platformPay = await createPlatformPay(stripe, {
      ...options,
      intent: { ...options.intent, onConfirm },
    });
    let finish: (value: unknown) => void = () => undefined;
    native.presentPlatformPay.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    const present = platformPay.present();
    await Promise.resolve();
    emit('onPlatformPayConfirmHandlerCallback', {
      requestId: 'req_confirm',
      paymentMethod,
    });
    await Promise.resolve();
    await Promise.resolve();
    finish({});
    await expect(present).resolves.toEqual({ status: 'completed' });
    expect(native.presentPlatformPay).toHaveBeenCalledWith(
      expect.objectContaining({
        fromPaymentsApi: true,
        isPaymentIntent: true,
      }),
      resolveClientArgs(stripe)
    );
    expect(onConfirm).toHaveBeenCalledWith({
      type: 'paymentMethod',
      paymentMethod,
      shouldSavePaymentMethod: false,
    });
    expect(native.platformPayIntentCreationCallback).toHaveBeenCalledWith({
      requestId: 'req_confirm',
      clientSecret: 'pi_from_js',
    });
  });

  it('answers a destroyed controller at once', async () => {
    Platform.OS = 'ios';
    const platformPay = await createPlatformPay(client(), options);
    let finish: (value: unknown) => void = () => undefined;
    native.presentPlatformPay.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    const present = platformPay.present();
    await Promise.resolve();
    await platformPay.destroy();
    emit('onPlatformPayConfirmHandlerCallback', {
      requestId: 'req_late',
      paymentMethod,
    });
    await Promise.resolve();
    expect(native.platformPayIntentCreationCallback).toHaveBeenCalledWith({
      requestId: 'req_late',
      error: {
        code: 'Failed',
        message: 'This Platform Pay is no longer active.',
        localizedMessage: 'This Platform Pay is no longer active.',
      },
    });
    finish({
      error: { code: 'Canceled', message: 'The payment has been canceled' },
    });
    await present;
  });

  it('returns the shipping update and shows an error when the handler throws', async () => {
    Platform.OS = 'ios';
    const onShippingContactSelected = jest
      .fn()
      .mockResolvedValueOnce({
        cartItems: [
          {
            label: 'Example, Inc.',
            amount: '12.99',
            paymentType: 'Immediate',
          },
        ],
      })
      .mockRejectedValueOnce(new Error('We don’t ship there.'));
    const platformPay = await createPlatformPay(client(), {
      ...options,
      applePay: { ...options.applePay!, onShippingContactSelected },
    });
    let finish: (value: unknown) => void = () => undefined;
    native.presentPlatformPay.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    const present = platformPay.present();
    await Promise.resolve();
    emit('onPlatformPayShippingContactSelected', {
      requestId: 'req_ship',
      shippingContact: { postalAddress: { postalCode: '94111' } },
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(native.platformPaySheetUpdateCallback).toHaveBeenCalledWith(
      expect.objectContaining({
        requestId: 'req_ship',
        cartItems: [expect.objectContaining({ amount: '12.99' })],
      })
    );
    emit('onPlatformPayShippingContactSelected', {
      requestId: 'req_ship_fail',
      shippingContact: { postalAddress: { postalCode: '00000' } },
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(native.platformPaySheetUpdateCallback).toHaveBeenCalledWith(
      expect.objectContaining({
        requestId: 'req_ship_fail',
        failed: true,
        errors: [expect.objectContaining({ message: 'We don’t ship there.' })],
      })
    );
    finish({});
    await present;
  });

  it('creates a PaymentMethod, asks onConfirm, and confirms on Android', async () => {
    Platform.OS = 'android';
    const stripe = client();
    const onConfirm = jest.fn(async () => ({ clientSecret: 'pi_android' }));
    const platformPay = await createPlatformPay(stripe, {
      ...options,
      intent: { ...options.intent, onConfirm },
    });
    await expect(platformPay.present()).resolves.toEqual({
      status: 'completed',
    });
    expect(native.createPlatformPayPaymentMethod).toHaveBeenCalledWith(
      expect.objectContaining({
        fromPaymentsApi: true,
        googlePay: expect.objectContaining({ amount: 1099 }),
      }),
      false,
      resolveClientArgs(stripe)
    );
    expect(onConfirm).toHaveBeenCalled();
    expect(native.confirmPayment).toHaveBeenCalledWith(
      'pi_android',
      {
        paymentMethodType: 'Card',
        paymentMethodData: { paymentMethodId: 'pm_wallet' },
      },
      {},
      resolveClientArgs(stripe)
    );
    expect(native.presentPlatformPay).not.toHaveBeenCalled();
    expect(native.retrievePaymentIntent).toHaveBeenCalledWith(
      'pi_android',
      resolveClientArgs(stripe)
    );
  });

  it('completes Android present when retrieve already shows Succeeded', async () => {
    Platform.OS = 'android';
    native.retrievePaymentIntent.mockResolvedValueOnce({
      paymentIntent: { status: 'Succeeded' },
    });
    const platformPay = await createPlatformPay(client(), options);
    await expect(platformPay.present()).resolves.toEqual({
      status: 'completed',
    });
    expect(native.confirmPayment).not.toHaveBeenCalled();
  });

  it('completes Android present when retrieve already shows RequiresCapture', async () => {
    Platform.OS = 'android';
    native.retrievePaymentIntent.mockResolvedValueOnce({
      paymentIntent: { status: 'RequiresCapture' },
    });
    const platformPay = await createPlatformPay(client(), options);
    await expect(platformPay.present()).resolves.toEqual({
      status: 'completed',
    });
    expect(native.confirmPayment).not.toHaveBeenCalled();
  });

  it('completes Android SetupIntent present when retrieve already shows Succeeded', async () => {
    Platform.OS = 'android';
    native.retrieveSetupIntent.mockResolvedValueOnce({
      setupIntent: { status: 'Succeeded' },
    });
    const platformPay = await createPlatformPay(client(), {
      ...options,
      intent: {
        mode: {
          type: 'setup',
          currencyCode: 'USD',
          setupFutureUsage: 'OffSession' as never,
        },
        onConfirm: async () => ({ clientSecret: 'seti_android' }),
      },
    });
    await expect(platformPay.present()).resolves.toEqual({
      status: 'completed',
    });
    expect(native.confirmSetupIntent).not.toHaveBeenCalled();
  });

  it('confirms on Android when retrieve fails', async () => {
    Platform.OS = 'android';
    native.retrievePaymentIntent.mockRejectedValueOnce(new Error('offline'));
    const platformPay = await createPlatformPay(client(), options);
    await expect(platformPay.present()).resolves.toEqual({
      status: 'completed',
    });
    expect(native.confirmPayment).toHaveBeenCalled();
  });

  it('prefers localizedMessage from an Android onConfirm error', async () => {
    Platform.OS = 'android';
    const platformPay = await createPlatformPay(client(), {
      ...options,
      intent: {
        ...options.intent,
        onConfirm: async () => ({
          error: { message: 'no secret', localizedMessage: 'Try again.' },
        }),
      },
    });
    await expect(platformPay.present()).resolves.toMatchObject({
      status: 'failed',
      error: expect.objectContaining({ message: 'Try again.' }),
    });
  });

  it('maps a cancel and a second present', async () => {
    Platform.OS = 'ios';
    native.presentPlatformPay.mockResolvedValueOnce({
      error: { code: 'Canceled', message: 'The payment has been canceled' },
    });
    const platformPay = await createPlatformPay(client(), options);
    await expect(platformPay.present()).resolves.toEqual({
      status: 'canceled',
    });
    let finish: (value: unknown) => void = () => undefined;
    native.presentPlatformPay.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    const first = platformPay.present();
    await expect(platformPay.present()).resolves.toMatchObject({
      status: 'failed',
    });
    finish({});
    await first;
  });

  it('answers coupon, shipping method, and order tracking events', async () => {
    Platform.OS = 'ios';
    const onCouponCodeEntered = jest.fn(async () => ({
      cartItems: [
        {
          label: 'Example, Inc.',
          amount: '9.99',
          paymentType: 'Immediate' as never,
        },
      ],
    }));
    const onShippingMethodSelected = jest.fn(async () => ({
      shippingMethods: [
        {
          identifier: 'express',
          label: 'Express',
          amount: '5.00',
        },
      ],
    }));
    const setOrderTracking = jest.fn(async () => ({
      orderTypeIdentifier: 'com.example.order',
      orderIdentifier: 'order_1',
      webServiceUrl: 'https://example.com/order',
      authenticationToken: 'token',
    }));
    const platformPay = await createPlatformPay(client(), {
      ...options,
      applePay: {
        ...options.applePay!,
        onShippingMethodSelected,
        setOrderTracking,
      },
    });
    let finish: (value: unknown) => void = () => undefined;
    native.presentPlatformPay.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    const present = platformPay.present();
    await Promise.resolve();
    emit('onPlatformPayShippingMethodSelected', {
      requestId: 'req_method',
      shippingMethod: { identifier: 'express' },
    });
    emit('onPlatformPayOrderTracking', {});
    await Promise.resolve();
    await Promise.resolve();
    expect(onShippingMethodSelected).toHaveBeenCalled();
    expect(native.configureOrderTracking).toHaveBeenCalledWith(
      'com.example.order',
      'order_1',
      'https://example.com/order',
      'token'
    );
    finish({});
    await present;

    native.createPlatformPayPaymentMethod.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    const created = createPlatformPayPaymentMethod(client(), {
      applePay: {
        ...options.applePay!,
        supportsCouponCode: true,
        onCouponCodeEntered,
      },
    });
    await Promise.resolve();
    emit('onPlatformPayCouponCodeEntered', {
      requestId: 'req_coupon',
      couponCode: 'SAVE',
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(onCouponCodeEntered).toHaveBeenCalledWith({ couponCode: 'SAVE' });
    finish({ paymentMethod });
    await created;
  });

  it('still closes order tracking when the handler throws', async () => {
    Platform.OS = 'ios';
    const setOrderTracking = jest.fn(() => {
      throw new Error('no order');
    });
    const platformPay = await createPlatformPay(client(), {
      ...options,
      applePay: {
        ...options.applePay!,
        setOrderTracking,
      },
    });
    let finish: (value: unknown) => void = () => undefined;
    native.presentPlatformPay.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    const present = platformPay.present();
    await Promise.resolve();
    emit('onPlatformPayOrderTracking', {});
    await Promise.resolve();
    await Promise.resolve();
    expect(native.configureOrderTracking).toHaveBeenCalledWith('', '', '', '');
    finish({});
    await present;
  });

  it('confirms a SetupIntent on Android', async () => {
    Platform.OS = 'android';
    const platformPay = await createPlatformPay(client(), {
      ...options,
      intent: {
        mode: {
          type: 'setup',
          currencyCode: 'USD',
          setupFutureUsage: 'OffSession' as never,
        },
        onConfirm: async () => ({ clientSecret: 'seti_secret' }),
      },
    });
    await expect(platformPay.present()).resolves.toEqual({
      status: 'completed',
    });
    expect(native.confirmSetupIntent).toHaveBeenCalled();
  });

  it('does not confirm on Android after destroy', async () => {
    Platform.OS = 'android';
    let finish: (value: unknown) => void = () => undefined;
    native.createPlatformPayPaymentMethod.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    const platformPay = await createPlatformPay(client(), options);
    const present = platformPay.present();
    await Promise.resolve();
    await platformPay.destroy();
    finish({ paymentMethod });
    await expect(present).resolves.toMatchObject({ status: 'failed' });
    expect(native.confirmPayment).not.toHaveBeenCalled();
  });

  it('answers onConfirm errors', async () => {
    Platform.OS = 'ios';
    const platformPay = await createPlatformPay(client(), {
      ...options,
      intent: {
        ...options.intent,
        onConfirm: async () => ({
          error: { message: 'no secret', localizedMessage: 'Try again.' },
        }),
      },
    });
    let finish: (value: unknown) => void = () => undefined;
    native.presentPlatformPay.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    const present = platformPay.present();
    await Promise.resolve();
    emit('onPlatformPayConfirmHandlerCallback', {
      requestId: 'req_err',
      paymentMethod,
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(native.platformPayIntentCreationCallback).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: 'req_err' })
    );
    finish({ error: { code: 'Failed', message: 'no secret' } });
    await present;
  });

  it('fails a second present while another session is live', async () => {
    Platform.OS = 'ios';
    const first = await createPlatformPay(client(), options);
    const second = await createPlatformPay(client(), options);
    let finish: (value: unknown) => void = () => undefined;
    native.presentPlatformPay.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    const present = first.present();
    await Promise.resolve();
    await expect(second.present()).resolves.toMatchObject({
      status: 'failed',
      error: expect.objectContaining({
        message: 'Apple Pay is already in progress',
      }),
    });
    finish({});
    await present;
  });

  it('names Google Pay when a second Android request is refused', async () => {
    Platform.OS = 'android';
    let finish: (value: unknown) => void = () => undefined;
    native.createPlatformPayPaymentMethod.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    const params = { googlePay: options.googlePay! };
    const first = createPlatformPayPaymentMethod(client(), params);
    await expect(
      createPlatformPayPaymentMethod(client(), params)
    ).rejects.toMatchObject({
      message: 'A Google Pay request is already in progress.',
    });
    finish({ paymentMethod });
    await expect(first).resolves.toMatchObject({ paymentMethod });
  });

  it('keeps an open sheet working when another controller is destroyed', async () => {
    Platform.OS = 'ios';
    const first = await createPlatformPay(client(), options);
    const second = await createPlatformPay(client(), options);
    let finish: (value: unknown) => void = () => undefined;
    native.presentPlatformPay.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    const present = first.present();
    await Promise.resolve();
    await second.destroy();
    emit('onPlatformPayConfirmHandlerCallback', {
      requestId: 'req_first',
      paymentMethod,
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(native.platformPayIntentCreationCallback.mock.calls).toEqual([
      [{ requestId: 'req_first', clientSecret: 'pi_secret' }],
    ]);
    expect(native.dismissPlatformPay).not.toHaveBeenCalled();
    finish({});
    await expect(present).resolves.toEqual({ status: 'completed' });
  });

  it('fails present when the wallet is missing for the platform', async () => {
    Platform.OS = 'ios';
    const ios = await createPlatformPay(client(), {
      intent: options.intent,
      googlePay: options.googlePay,
    });
    await expect(ios.present()).resolves.toMatchObject({ status: 'failed' });
    Platform.OS = 'android';
    const android = await createPlatformPay(client(), {
      intent: options.intent,
      applePay: options.applePay,
    });
    await expect(android.present()).resolves.toMatchObject({
      status: 'failed',
    });
  });

  it('dismisses and opens setup on iOS, and no-ops those on Android', async () => {
    Platform.OS = 'ios';
    const ios = await createPlatformPay(client(), options);
    await ios.dismiss();
    await ios.openSetup();
    expect(native.dismissPlatformPay).not.toHaveBeenCalled();
    expect(native.openApplePaySetup).toHaveBeenCalled();
    await ios.destroy();
    await expect(ios.dismiss()).rejects.toMatchObject({
      message: 'This Platform Pay has been destroyed.',
    });

    Platform.OS = 'android';
    native.dismissPlatformPay.mockClear();
    native.openApplePaySetup.mockClear();
    const android = await createPlatformPay(client(), options);
    await android.dismiss();
    await android.openSetup();
    expect(native.dismissPlatformPay).not.toHaveBeenCalled();
    expect(native.openApplePaySetup).not.toHaveBeenCalled();
  });

  it('answers shipping, coupon, and order tracking when no handler is set', async () => {
    Platform.OS = 'ios';
    const platformPay = await createPlatformPay(client(), options);
    let finish: (value: unknown) => void = () => undefined;
    native.presentPlatformPay.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    const present = platformPay.present();
    await Promise.resolve();
    emit('onPlatformPayShippingContactSelected', {
      requestId: 'req_no_contact',
      shippingContact: {},
    });
    emit('onPlatformPayShippingMethodSelected', {
      requestId: 'req_no_method',
      shippingMethod: {},
    });
    emit('onPlatformPayCouponCodeEntered', {
      requestId: 'req_no_coupon',
      couponCode: 'NONE',
    });
    emit('onPlatformPayOrderTracking', {});
    await Promise.resolve();
    await Promise.resolve();
    expect(native.platformPaySheetUpdateCallback).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: 'req_no_contact' })
    );
    expect(native.configureOrderTracking).toHaveBeenCalledWith('', '', '', '');
    finish({});
    await present;
  });

  it('fails onConfirm and shipping method requests when the handler throws', async () => {
    Platform.OS = 'ios';
    const fail = (message: string) => async () => {
      throw new Error(message);
    };
    const platformPay = await createPlatformPay(client(), {
      ...options,
      intent: { ...options.intent, onConfirm: fail('server down') },
      applePay: {
        ...options.applePay!,
        onShippingMethodSelected: fail('no such method'),
      },
    });
    let finish: (value: unknown) => void = () => undefined;
    native.presentPlatformPay.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    const present = platformPay.present();
    await Promise.resolve();
    emit('onPlatformPayConfirmHandlerCallback', {
      requestId: 'req_confirm',
      paymentMethod,
    });
    emit('onPlatformPayShippingMethodSelected', {
      requestId: 'req_method',
      shippingMethod: {},
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(native.platformPayIntentCreationCallback.mock.calls).toEqual([
      [
        {
          requestId: 'req_confirm',
          error: {
            code: 'Failed',
            message: 'server down',
            localizedMessage: 'server down',
          },
        },
      ],
    ]);
    expect(native.platformPaySheetUpdateCallback.mock.calls).toEqual([
      [{ requestId: 'req_method', failed: true }],
    ]);
    finish({ error: { code: 'Failed', message: 'server down' } });
    await present;
  });

  it('fails late shipping requests after destroy without calling the handlers', async () => {
    Platform.OS = 'ios';
    const handler = jest.fn(async () => ({}));
    const platformPay = await createPlatformPay(client(), {
      ...options,
      applePay: {
        ...options.applePay!,
        onShippingContactSelected: handler,
        onShippingMethodSelected: handler,
      },
    });
    let finish: (value: unknown) => void = () => undefined;
    native.presentPlatformPay.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    const present = platformPay.present();
    await Promise.resolve();
    await platformPay.destroy();
    emit('onPlatformPayShippingContactSelected', {
      requestId: 'req_contact',
      shippingContact: {},
    });
    emit('onPlatformPayShippingMethodSelected', {
      requestId: 'req_method',
      shippingMethod: {},
    });
    await new Promise((resolve) => setImmediate(resolve));
    const message = 'This Platform Pay is no longer active.';
    expect(native.platformPaySheetUpdateCallback.mock.calls).toEqual([
      [
        {
          requestId: 'req_contact',
          errors: [{ errorType: 'UnserviceableShippingAddress', message }],
          failed: true,
        },
      ],
      [{ requestId: 'req_method', failed: true }],
    ]);
    expect(handler).not.toHaveBeenCalled();
    finish({
      error: { code: 'Canceled', message: 'The payment has been canceled' },
    });
    await present;
  });

  it('fails a coupon request when the handler throws, and one that arrives after the sheet closed', async () => {
    Platform.OS = 'ios';
    const onCouponCodeEntered = jest.fn(async () => {
      throw new Error('expired');
    });
    let finish: (value: unknown) => void = () => undefined;
    native.createPlatformPayPaymentMethod.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    const created = createPlatformPayPaymentMethod(client(), {
      applePay: {
        ...options.applePay!,
        supportsCouponCode: true,
        onCouponCodeEntered,
      },
    });
    await Promise.resolve();
    const enter = async (requestId: string) => {
      emit('onPlatformPayCouponCodeEntered', {
        requestId,
        couponCode: 'OLD',
      });
      await new Promise((resolve) => setImmediate(resolve));
    };
    await enter('req_open');
    finish({ paymentMethod });
    await created;
    await enter('req_late');
    const failed = (requestId: string, message: string) => [
      {
        requestId,
        errors: [{ errorType: 'InvalidCouponCode', message }],
        failed: true,
      },
    ];
    expect(native.platformPaySheetUpdateCallback.mock.calls).toEqual([
      failed('req_open', 'expired'),
      failed('req_late', 'This Platform Pay is no longer active.'),
    ]);
    expect(onCouponCodeEntered).toHaveBeenCalledTimes(1);
  });

  it('fails Android present when onConfirm throws or returns no secret', async () => {
    Platform.OS = 'android';
    const throwing = await createPlatformPay(client(), {
      ...options,
      intent: {
        ...options.intent,
        onConfirm: async () => {
          throw new Error('server down');
        },
      },
    });
    await expect(throwing.present()).resolves.toMatchObject({
      status: 'failed',
    });
    const empty = await createPlatformPay(client(), {
      ...options,
      intent: {
        ...options.intent,
        onConfirm: async () => ({ error: { message: 'no secret' } }),
      },
    });
    await expect(empty.present()).resolves.toMatchObject({
      status: 'failed',
      error: expect.objectContaining({ message: 'no secret' }),
    });
  });

  it('maps a failed native present and a thrown present', async () => {
    Platform.OS = 'ios';
    native.presentPlatformPay.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'sheet failed' },
    });
    const platformPay = await createPlatformPay(client(), options);
    await expect(platformPay.present()).resolves.toMatchObject({
      status: 'failed',
    });
    native.presentPlatformPay.mockRejectedValueOnce(new Error('bridge down'));
    await expect(platformPay.present()).resolves.toMatchObject({
      status: 'failed',
    });
    await expect(platformPay.isSupported()).resolves.toBe(true);
  });
});
