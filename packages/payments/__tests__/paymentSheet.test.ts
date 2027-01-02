import { TurboModuleRegistry } from 'react-native';
import {
  FailedError,
  StripeError,
  TimeoutError,
  createStripeClient,
  type StripeClient,
} from '@stripe/react-native-core';
import type { PaymentSheet } from '../src';
import {
  createFlowController,
  createPaymentSheet,
  resetPaymentSheetCustomer,
} from '../src';
import type { CreatePaymentSheetOptions } from '../src';

const getEnforcing = TurboModuleRegistry.getEnforcing.bind(TurboModuleRegistry);

type Handler = (event: Record<string, unknown>) => void;

const listeners: Record<string, Handler[]> = {
  onConfirmHandlerCallback: [],
  onConfirmationTokenHandlerCallback: [],
  onCustomPaymentMethodConfirmHandlerCallback: [],
  onOrderTrackingCallback: [],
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
  initPaymentSheet: jest.fn(),
  presentPaymentSheet: jest.fn(),
  confirmPaymentSheetPayment: jest.fn(),
  resetPaymentSheetCustomer: jest.fn(),
  intentCreationCallback: jest.fn(),
  confirmationTokenCreationCallback: jest.fn(),
  customPaymentMethodResultCallback: jest.fn(),
  configureOrderTracking: jest.fn(),
  onConfirmHandlerCallback: emitter('onConfirmHandlerCallback'),
  onConfirmationTokenHandlerCallback: emitter(
    'onConfirmationTokenHandlerCallback'
  ),
  onCustomPaymentMethodConfirmHandlerCallback: emitter(
    'onCustomPaymentMethodConfirmHandlerCallback'
  ),
  onOrderTrackingCallback: emitter('onOrderTrackingCallback'),
};

function client(): StripeClient {
  return createStripeClient({ publishableKey: 'pk_test_sheet' });
}

const paymentIntentOptions: CreatePaymentSheetOptions = {
  paymentIntentClientSecret: 'pi_123_secret_456',
  merchantDisplayName: 'Example Ltd.',
  returnURL: 'myapp://stripe-redirect',
};

const intentOptions: CreatePaymentSheetOptions = {
  merchantDisplayName: 'Example Ltd.',
  returnURL: 'myapp://stripe-redirect',
  intent: {
    mode: {
      type: 'payment',
      amount: 1099,
      currencyCode: 'USD',
      captureMethod: 'Automatic' as PaymentSheet.CaptureMethod,
    },
    onConfirm: async () => ({ clientSecret: 'pi_deferred_secret' }),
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
  native.initPaymentSheet.mockResolvedValue([]);
  native.presentPaymentSheet.mockResolvedValue([]);
  native.confirmPaymentSheetPayment.mockResolvedValue([]);
  native.resetPaymentSheetCustomer.mockResolvedValue(null);
  native.intentCreationCallback.mockResolvedValue(undefined);
  native.confirmationTokenCreationCallback.mockResolvedValue(undefined);
  native.customPaymentMethodResultCallback.mockResolvedValue(undefined);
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

describe('createPaymentSheet', () => {
  it('loads with a sheetId and sends the client', async () => {
    const sheet = await createPaymentSheet(client(), paymentIntentOptions);

    expect(sheet.status).toBe('ready');
    expect(native.initPaymentSheet).toHaveBeenCalledTimes(1);
    const params = native.initPaymentSheet.mock.calls[0][0];
    expect(params.sheetId).toEqual(expect.any(String));
    expect(params.paymentIntentClientSecret).toBe('pi_123_secret_456');
    expect(params.client).toEqual({ publishableKey: 'pk_test_sheet' });
    expect(params.update).toBeUndefined();
    expect(native.initPaymentSheet.mock.calls[0][1]).toBeUndefined();

    await sheet.destroy();
  });

  it.each([null, undefined])(
    'throws a StripeError for a %s client',
    async (missing) => {
      await expect(
        createPaymentSheet(
          missing as unknown as StripeClient,
          paymentIntentOptions
        )
      ).rejects.toMatchObject({
        code: 'Failed',
        message: 'A StripeClient is required.',
      });
    }
  );

  it('maps a completed present, including an empty Android map', async () => {
    const sheet = await createPaymentSheet(client(), paymentIntentOptions);
    native.presentPaymentSheet.mockResolvedValueOnce({});

    await expect(sheet.present()).resolves.toEqual({ status: 'completed' });
    expect(native.presentPaymentSheet).toHaveBeenCalledWith(
      expect.objectContaining({
        sheetId: native.initPaymentSheet.mock.calls[0][0].sheetId,
      })
    );
    await sheet.destroy();
  });

  it('maps a canceled present', async () => {
    const sheet = await createPaymentSheet(client(), paymentIntentOptions);
    native.presentPaymentSheet.mockResolvedValueOnce({
      error: { code: 'Canceled', message: 'The payment has been canceled' },
    });

    await expect(sheet.present()).resolves.toEqual({ status: 'canceled' });
    await sheet.destroy();
  });

  it('maps a failed present', async () => {
    const sheet = await createPaymentSheet(client(), paymentIntentOptions);
    native.presentPaymentSheet.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'Card declined' },
    });

    const result = await sheet.present();
    expect(result.status).toBe('failed');
    if (result.status === 'failed') {
      expect(result.error).toBeInstanceOf(StripeError);
      expect(result.error.message).toBe('Card declined');
    }
    await sheet.destroy();
  });

  it('maps a timeout present to failed', async () => {
    const sheet = await createPaymentSheet(client(), paymentIntentOptions);
    native.presentPaymentSheet.mockResolvedValueOnce({
      error: { code: 'Timeout', message: 'The payment has timed out.' },
    });

    const result = await sheet.present({ timeout: 1000 });
    expect(result.status).toBe('failed');
    if (result.status === 'failed') {
      expect(result.error).toBeInstanceOf(TimeoutError);
    }
    await sheet.destroy();
  });

  it('maps an empty present answer to failed', async () => {
    const sheet = await createPaymentSheet(client(), paymentIntentOptions);
    native.presentPaymentSheet.mockResolvedValueOnce(null);

    const result = await sheet.present();
    expect(result.status).toBe('failed');
    if (result.status === 'failed') {
      expect(result.error).toBeInstanceOf(FailedError);
    }
    await sheet.destroy();
  });

  it('returns failed for a second present while one runs', async () => {
    const sheet = await createPaymentSheet(client(), paymentIntentOptions);
    let finish: (value: unknown) => void = () => undefined;
    native.presentPaymentSheet.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );

    const first = sheet.present();
    const second = await sheet.present();
    expect(second.status).toBe('failed');
    if (second.status === 'failed') {
      expect(second.error.message).toBe(
        'A Payment Sheet present is already in progress.'
      );
    }
    finish([]);
    await expect(first).resolves.toEqual({ status: 'completed' });
    await sheet.destroy();
  });

  it('answers a payment method onConfirm with the request id', async () => {
    const onConfirm = jest.fn(async () => ({
      clientSecret: 'pi_from_server',
    }));
    const sheet = await createPaymentSheet(client(), {
      merchantDisplayName: 'Example Ltd.',
      intent: {
        mode: intentOptions.intent!.mode,
        onConfirm,
      },
    });
    const sheetId = native.initPaymentSheet.mock.calls[0][0].sheetId;

    emit('onConfirmHandlerCallback', {
      sheetId,
      requestId: 'req-pm',
      paymentMethod: { id: 'pm_123' },
      shouldSavePaymentMethod: true,
    });
    await Promise.resolve();
    await Promise.resolve();

    expect(onConfirm).toHaveBeenCalledWith({
      type: 'paymentMethod',
      paymentMethod: { id: 'pm_123' },
      shouldSavePaymentMethod: true,
    });
    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      clientSecret: 'pi_from_server',
      requestId: 'req-pm',
    });
    await sheet.destroy();
  });

  it('answers a confirmation token onConfirm with the request id', async () => {
    const onConfirm = jest.fn(async () => ({
      clientSecret: 'pi_from_token',
    }));
    const sheet = await createPaymentSheet(client(), {
      merchantDisplayName: 'Example Ltd.',
      intent: {
        mode: intentOptions.intent!.mode,
        confirmWith: 'confirmationToken',
        onConfirm,
      },
    });
    const sheetId = native.initPaymentSheet.mock.calls[0][0].sheetId;
    expect(
      native.initPaymentSheet.mock.calls[0][0].intentConfiguration
        .confirmationTokenConfirmHandler
    ).toBe(true);

    emit('onConfirmationTokenHandlerCallback', {
      sheetId,
      requestId: 'req-token',
      confirmationToken: { id: 'ctoken_123' },
    });
    await Promise.resolve();
    await Promise.resolve();

    expect(onConfirm).toHaveBeenCalledWith({
      type: 'confirmationToken',
      confirmationToken: { id: 'ctoken_123' },
    });
    expect(native.confirmationTokenCreationCallback).toHaveBeenCalledWith({
      clientSecret: 'pi_from_token',
      requestId: 'req-token',
    });
    await sheet.destroy();
  });

  it('answers native when onConfirm throws', async () => {
    const sheet = await createPaymentSheet(client(), {
      merchantDisplayName: 'Example Ltd.',
      intent: {
        mode: intentOptions.intent!.mode,
        onConfirm: async () => {
          throw new Error('server failed');
        },
      },
    });
    const sheetId = native.initPaymentSheet.mock.calls[0][0].sheetId;

    emit('onConfirmHandlerCallback', {
      sheetId,
      requestId: 'req-throw',
      paymentMethod: { id: 'pm_123' },
      shouldSavePaymentMethod: false,
    });
    await Promise.resolve();
    await Promise.resolve();

    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      error: {
        code: 'Failed',
        message: 'server failed',
        localizedMessage: 'server failed',
      },
      requestId: 'req-throw',
    });
    await sheet.destroy();
  });

  it('sends the app localizedMessage when onConfirm returns an error', async () => {
    const sheet = await createPaymentSheet(client(), {
      merchantDisplayName: 'Example Ltd.',
      intent: {
        mode: intentOptions.intent!.mode,
        onConfirm: async () => ({
          error: {
            code: 'Failed',
            message: 'card declined',
            localizedMessage: 'Your card was declined.',
          },
        }),
      },
    });
    const sheetId = native.initPaymentSheet.mock.calls[0][0].sheetId;

    emit('onConfirmHandlerCallback', {
      sheetId,
      requestId: 'req-localized',
      paymentMethod: { id: 'pm_123' },
      shouldSavePaymentMethod: false,
    });
    await Promise.resolve();
    await Promise.resolve();

    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      error: {
        code: 'Failed',
        message: 'card declined',
        localizedMessage: 'Your card was declined.',
      },
      requestId: 'req-localized',
    });
    await sheet.destroy();
  });

  it('answers a request after destroy with an error', async () => {
    const onConfirm = jest.fn(async () => ({
      clientSecret: 'pi_from_server',
    }));
    const sheet = await createPaymentSheet(client(), {
      merchantDisplayName: 'Example Ltd.',
      intent: {
        mode: intentOptions.intent!.mode,
        onConfirm,
      },
    });
    const sheetId = native.initPaymentSheet.mock.calls[0][0].sheetId;
    await sheet.destroy();

    emit('onConfirmHandlerCallback', {
      sheetId,
      requestId: 'req-late',
      paymentMethod: { id: 'pm_123' },
      shouldSavePaymentMethod: false,
    });
    await Promise.resolve();
    await Promise.resolve();

    expect(onConfirm).not.toHaveBeenCalled();
    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      error: {
        code: 'Failed',
        message: 'This Payment Sheet is no longer active.',
        localizedMessage: 'This Payment Sheet is no longer active.',
      },
      requestId: 'req-late',
    });
  });

  it('answers a late request after destroy has removed the session', async () => {
    const onConfirm = jest.fn(async () => ({
      clientSecret: 'pi_from_server',
    }));
    const confirmCustomPaymentMethodCallback = jest.fn();
    const sheet = await createPaymentSheet(client(), {
      merchantDisplayName: 'Example Ltd.',
      intent: {
        mode: intentOptions.intent!.mode,
        confirmWith: 'confirmationToken',
        onConfirm,
      },
      customPaymentMethodConfiguration: {
        customPaymentMethods: [{ id: 'cpmt_123' }],
        confirmCustomPaymentMethodCallback,
      },
    });
    const sheetId = native.initPaymentSheet.mock.calls[0][0].sheetId;
    await sheet.destroy();

    emit('onConfirmationTokenHandlerCallback', {
      sheetId,
      requestId: 'req-token-gone',
      confirmationToken: { id: 'ctoken_123' },
    });
    emit('onCustomPaymentMethodConfirmHandlerCallback', {
      sheetId,
      requestId: 'req-cpm-gone',
      customPaymentMethod: { id: 'cpmt_123' },
      billingDetails: null,
    });
    await Promise.resolve();
    await Promise.resolve();

    expect(onConfirm).not.toHaveBeenCalled();
    expect(confirmCustomPaymentMethodCallback).not.toHaveBeenCalled();
    expect(native.confirmationTokenCreationCallback).toHaveBeenCalledWith({
      error: {
        code: 'Failed',
        message: 'This Payment Sheet is no longer active.',
        localizedMessage: 'This Payment Sheet is no longer active.',
      },
      requestId: 'req-token-gone',
    });
    expect(native.customPaymentMethodResultCallback).toHaveBeenCalledWith({
      status: 'failed',
      error: 'This Payment Sheet is no longer active.',
      requestId: 'req-cpm-gone',
    });
  });

  it('answers a typed request whose sheetId has no live session', async () => {
    const sheet = await createPaymentSheet(client(), intentOptions);

    emit('onConfirmHandlerCallback', {
      sheetId: 'payment-sheet-unknown',
      requestId: 'req-unknown',
      paymentMethod: { id: 'pm_123' },
      shouldSavePaymentMethod: false,
    });
    await Promise.resolve();
    await Promise.resolve();

    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      error: {
        code: 'Failed',
        message: 'This Payment Sheet is no longer active.',
        localizedMessage: 'This Payment Sheet is no longer active.',
      },
      requestId: 'req-unknown',
    });
    await sheet.destroy();
  });

  it('returns canceled when a newer update finishes first', async () => {
    const sheet = await createPaymentSheet(client(), intentOptions);
    let finishFirst: (value: unknown) => void = () => undefined;
    native.initPaymentSheet
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishFirst = resolve;
          })
      )
      .mockResolvedValueOnce([]);

    const first = sheet.update({
      mode: {
        type: 'payment',
        amount: 2000,
        currencyCode: 'USD',
        captureMethod: 'Automatic' as PaymentSheet.CaptureMethod,
      },
    });
    const second = sheet.update({
      mode: {
        type: 'payment',
        amount: 3000,
        currencyCode: 'EUR',
        captureMethod: 'Automatic' as PaymentSheet.CaptureMethod,
      },
    });
    await expect(second).resolves.toBe('succeeded');
    finishFirst([]);
    await expect(first).resolves.toBe('canceled');
    await sheet.destroy();
  });

  it('throws when create fails to load', async () => {
    native.initPaymentSheet.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'load failed' },
    });

    await expect(
      createPaymentSheet(client(), paymentIntentOptions)
    ).rejects.toMatchObject({
      code: 'Failed',
      message: 'load failed',
    });
  });

  it('throws when createFlowController fails to load', async () => {
    native.initPaymentSheet.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'load failed' },
    });

    await expect(
      createFlowController(client(), paymentIntentOptions)
    ).rejects.toMatchObject({
      code: 'Failed',
      message: 'load failed',
    });
  });

  it('throws when update is called without intent', async () => {
    const sheet = await createPaymentSheet(client(), paymentIntentOptions);
    await expect(sheet.update({})).rejects.toMatchObject({
      code: 'Failed',
      message:
        'update is only available when the sheet was created with intent. Destroy this sheet and create it again.',
    });
    await sheet.destroy();
  });

  it('restores the last loaded options when the newest update fails', async () => {
    const sheet = await createPaymentSheet(client(), intentOptions);
    native.initPaymentSheet.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'update failed' },
    });

    await expect(
      sheet.update({
        mode: {
          type: 'payment',
          amount: 5000,
          currencyCode: 'USD',
          captureMethod: 'Automatic' as PaymentSheet.CaptureMethod,
        },
      })
    ).resolves.toBe('failed');

    native.initPaymentSheet.mockResolvedValueOnce([]);
    await expect(sheet.update({})).resolves.toBe('succeeded');
    expect(
      native.initPaymentSheet.mock.calls[
        native.initPaymentSheet.mock.calls.length - 1
      ]?.[0].intentConfiguration.mode.amount
    ).toBe(1099);
    await sheet.destroy();
  });

  it('keeps the last successful load when a newer update fails', async () => {
    const sheet = await createPaymentSheet(client(), intentOptions);
    let finishFirst: (value: unknown) => void = () => undefined;
    let failSecond: (value: unknown) => void = () => undefined;
    native.initPaymentSheet
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishFirst = resolve;
          })
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            failSecond = resolve;
          })
      );

    const first = sheet.update({
      mode: {
        type: 'payment',
        amount: 2000,
        currencyCode: 'USD',
        captureMethod: 'Automatic' as PaymentSheet.CaptureMethod,
      },
    });
    const second = sheet.update({
      mode: {
        type: 'payment',
        amount: 3000,
        currencyCode: 'EUR',
        captureMethod: 'Automatic' as PaymentSheet.CaptureMethod,
      },
    });
    finishFirst([]);
    await expect(first).resolves.toBe('canceled');
    failSecond({
      error: { code: 'Failed', message: 'update failed' },
    });
    await expect(second).resolves.toBe('failed');

    native.initPaymentSheet.mockResolvedValueOnce([]);
    await expect(sheet.update({})).resolves.toBe('succeeded');
    expect(
      native.initPaymentSheet.mock.calls[
        native.initPaymentSheet.mock.calls.length - 1
      ]?.[0].intentConfiguration.mode.amount
    ).toBe(2000);
    await sheet.destroy();
  });

  it('keeps a successful older load when a newer update fails first', async () => {
    const sheet = await createPaymentSheet(client(), intentOptions);
    let finishFirst: (value: unknown) => void = () => undefined;
    let failSecond: (value: unknown) => void = () => undefined;
    native.initPaymentSheet
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishFirst = resolve;
          })
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            failSecond = resolve;
          })
      );

    const first = sheet.update({
      mode: {
        type: 'payment',
        amount: 2000,
        currencyCode: 'USD',
        captureMethod: 'Automatic' as PaymentSheet.CaptureMethod,
      },
    });
    const second = sheet.update({
      mode: {
        type: 'payment',
        amount: 3000,
        currencyCode: 'EUR',
        captureMethod: 'Automatic' as PaymentSheet.CaptureMethod,
      },
    });
    failSecond({
      error: { code: 'Failed', message: 'update failed' },
    });
    await expect(second).resolves.toBe('failed');
    finishFirst([]);
    await expect(first).resolves.toBe('canceled');

    native.initPaymentSheet.mockResolvedValueOnce([]);
    await expect(sheet.update({})).resolves.toBe('succeeded');
    expect(
      native.initPaymentSheet.mock.calls[
        native.initPaymentSheet.mock.calls.length - 1
      ]?.[0].intentConfiguration.mode.amount
    ).toBe(2000);
    await sheet.destroy();
  });

  it('replaces mode as a whole on update', async () => {
    const sheet = await createPaymentSheet(client(), intentOptions);
    await expect(
      sheet.update({
        mode: {
          type: 'setup',
          setupFutureUsage: 'OffSession',
        },
      })
    ).resolves.toBe('succeeded');

    const updateParams =
      native.initPaymentSheet.mock.calls[
        native.initPaymentSheet.mock.calls.length - 1
      ]?.[0];
    expect(updateParams.update).toBe(true);
    expect(updateParams.sheetId).toBe(
      native.initPaymentSheet.mock.calls[0][0].sheetId
    );
    const mode = updateParams.intentConfiguration.mode;
    expect(mode).toEqual({
      type: 'setup',
      setupFutureUsage: 'OffSession',
    });
    expect(mode.amount).toBeUndefined();
    await sheet.destroy();
  });

  it('answers a custom payment method event with the request id', async () => {
    const confirmCustomPaymentMethodCallback = jest.fn(
      (_method, _billing, resultHandler) => {
        resultHandler({ status: 'completed' });
      }
    );
    const sheet = await createPaymentSheet(client(), {
      ...paymentIntentOptions,
      customPaymentMethodConfiguration: {
        customPaymentMethods: [{ id: 'cpmt_123' }],
        confirmCustomPaymentMethodCallback,
      },
    });
    const sheetId = native.initPaymentSheet.mock.calls[0][0].sheetId;

    emit('onCustomPaymentMethodConfirmHandlerCallback', {
      sheetId,
      requestId: 'req-cpm',
      customPaymentMethod: { id: 'cpmt_123' },
      billingDetails: null,
    });
    await Promise.resolve();
    await Promise.resolve();

    expect(confirmCustomPaymentMethodCallback).toHaveBeenCalled();
    expect(native.customPaymentMethodResultCallback).toHaveBeenCalledWith({
      status: 'completed',
      requestId: 'req-cpm',
    });
    await sheet.destroy();
  });

  it('passes order tracking arguments in native order', async () => {
    const setOrderTracking = jest.fn(() => ({
      orderTypeIdentifier: 'order-type',
      orderIdentifier: 'order-id',
      webServiceUrl: 'https://example.test',
      authenticationToken: 'token',
    }));
    const sheet = await createPaymentSheet(client(), {
      ...paymentIntentOptions,
      applePay: {
        merchantCountryCode: 'US',
        setOrderTracking,
      },
    });
    const sheetId = native.initPaymentSheet.mock.calls[0][0].sheetId;

    emit('onOrderTrackingCallback', { sheetId });
    await Promise.resolve();

    expect(setOrderTracking).toHaveBeenCalled();
    expect(native.configureOrderTracking).toHaveBeenCalledWith(
      'order-type',
      'order-id',
      'https://example.test',
      'token'
    );
    await sheet.destroy();
  });

  it('still closes order tracking when the handler throws', async () => {
    const setOrderTracking = jest.fn(() => {
      throw new Error('no order');
    });
    const sheet = await createPaymentSheet(client(), {
      ...paymentIntentOptions,
      applePay: {
        merchantCountryCode: 'US',
        setOrderTracking,
      },
    });
    const sheetId = native.initPaymentSheet.mock.calls[0][0].sheetId;

    emit('onOrderTrackingCallback', { sheetId });
    await Promise.resolve();
    await Promise.resolve();

    expect(native.configureOrderTracking).toHaveBeenCalledWith('', '', '', '');
    await sheet.destroy();
  });

  it('keeps answering onConfirm while present is open after destroy', async () => {
    const onConfirm = jest.fn(async () => ({
      clientSecret: 'pi_from_server',
    }));
    const sheet = await createPaymentSheet(client(), {
      merchantDisplayName: 'Example Ltd.',
      intent: {
        mode: intentOptions.intent!.mode,
        onConfirm,
      },
    });
    const sheetId = native.initPaymentSheet.mock.calls[0][0].sheetId;
    let finish: (value: unknown) => void = () => undefined;
    native.presentPaymentSheet.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );

    const presenting = sheet.present();
    await sheet.destroy();

    emit('onConfirmHandlerCallback', {
      sheetId,
      requestId: 'req-during',
      paymentMethod: { id: 'pm_123' },
      shouldSavePaymentMethod: false,
    });
    await Promise.resolve();
    await Promise.resolve();

    expect(onConfirm).toHaveBeenCalled();
    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      clientSecret: 'pi_from_server',
      requestId: 'req-during',
    });

    finish([]);
    await expect(presenting).resolves.toEqual({ status: 'completed' });

    emit('onConfirmHandlerCallback', {
      sheetId,
      requestId: 'req-after',
      paymentMethod: { id: 'pm_123' },
      shouldSavePaymentMethod: false,
    });
    await Promise.resolve();
    await Promise.resolve();

    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      error: {
        code: 'Failed',
        message: 'This Payment Sheet is no longer active.',
        localizedMessage: 'This Payment Sheet is no longer active.',
      },
      requestId: 'req-after',
    });
  });

  it('destroys the older controller when a newer sheet loads', async () => {
    const first = await createPaymentSheet(client(), intentOptions);
    const second = await createPaymentSheet(client(), paymentIntentOptions);

    expect(first.status).toBe('destroyed');
    expect(second.status).toBe('ready');
    const present = await first.present();
    expect(present.status).toBe('failed');
    if (present.status === 'failed') {
      expect(present.error.message).toBe(
        'A newer Payment Sheet replaced this one. Create it again.'
      );
    }
    await expect(
      first.update({ mode: intentOptions.intent!.mode })
    ).rejects.toThrow(
      'A newer Payment Sheet replaced this one. Create it again.'
    );
    await second.destroy();
  });

  it('leaves the first sheet usable when a second create fails', async () => {
    const first = await createPaymentSheet(client(), paymentIntentOptions);
    native.initPaymentSheet.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'load failed' },
    });

    await expect(
      createPaymentSheet(client(), paymentIntentOptions)
    ).rejects.toMatchObject({ message: 'load failed' });

    expect(first.status).toBe('ready');
    native.presentPaymentSheet.mockResolvedValueOnce([]);
    await expect(first.present()).resolves.toEqual({ status: 'completed' });
  });

  it('keeps a presenting sheet answering until present finishes after a replace', async () => {
    const onConfirm = jest.fn(async () => ({
      clientSecret: 'pi_from_server',
    }));
    const first = await createPaymentSheet(client(), {
      merchantDisplayName: 'Example Ltd.',
      intent: {
        mode: intentOptions.intent!.mode,
        onConfirm,
      },
    });
    const sheetId = native.initPaymentSheet.mock.calls[0][0].sheetId;
    let finish: (value: unknown) => void = () => undefined;
    native.presentPaymentSheet.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );

    const presenting = first.present();
    await createPaymentSheet(client(), paymentIntentOptions);

    emit('onConfirmHandlerCallback', {
      sheetId,
      requestId: 'req-replaced',
      paymentMethod: { id: 'pm_123' },
      shouldSavePaymentMethod: false,
    });
    await Promise.resolve();
    await Promise.resolve();

    expect(onConfirm).toHaveBeenCalled();
    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      clientSecret: 'pi_from_server',
      requestId: 'req-replaced',
    });

    finish({
      error: { code: 'Canceled', message: 'The payment has been canceled' },
    });
    await expect(presenting).resolves.toEqual({ status: 'canceled' });
    expect(first.status).toBe('destroyed');
    const again = await first.present();
    expect(again.status).toBe('failed');
    if (again.status === 'failed') {
      expect(again.error.message).toBe(
        'A newer Payment Sheet replaced this one. Create it again.'
      );
    }
  });

  it('ends the controller after a completed payment', async () => {
    const sheet = await createPaymentSheet(client(), paymentIntentOptions);
    await expect(sheet.present()).resolves.toEqual({ status: 'completed' });

    expect(sheet.status).toBe('destroyed');
    const again = await sheet.present();
    expect(again.status).toBe('failed');
    if (again.status === 'failed') {
      expect(again.error.message).toBe(
        'This Payment Sheet already completed a payment. Create it again.'
      );
    }
  });

  it('answers a typed request after a completed payment as inactive', async () => {
    const onConfirm = jest.fn(async () => ({
      clientSecret: 'pi_from_server',
    }));
    const sheet = await createPaymentSheet(client(), {
      merchantDisplayName: 'Example Ltd.',
      intent: {
        mode: intentOptions.intent!.mode,
        onConfirm,
      },
    });
    const sheetId = native.initPaymentSheet.mock.calls[0][0].sheetId;
    await sheet.present();

    emit('onConfirmHandlerCallback', {
      sheetId,
      requestId: 'req-after-complete',
      paymentMethod: { id: 'pm_123' },
      shouldSavePaymentMethod: false,
    });
    await Promise.resolve();
    await Promise.resolve();

    expect(onConfirm).not.toHaveBeenCalled();
    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      error: {
        code: 'Failed',
        message: 'This Payment Sheet is no longer active.',
        localizedMessage: 'This Payment Sheet is no longer active.',
      },
      requestId: 'req-after-complete',
    });
  });

  it('closes order tracking when no session is live', async () => {
    const sheet = await createPaymentSheet(client(), paymentIntentOptions);
    emit('onOrderTrackingCallback', { sheetId: 'payment-sheet-unknown' });
    await Promise.resolve();

    expect(native.configureOrderTracking).toHaveBeenCalledWith('', '', '', '');
    await sheet.destroy();
  });

  it('closes order tracking when the sheet has no handler', async () => {
    const sheet = await createPaymentSheet(client(), {
      ...paymentIntentOptions,
      applePay: { merchantCountryCode: 'US' },
    });
    const sheetId = native.initPaymentSheet.mock.calls[0][0].sheetId;

    emit('onOrderTrackingCallback', { sheetId });
    await Promise.resolve();

    expect(native.configureOrderTracking).toHaveBeenCalledWith('', '', '', '');
    await sheet.destroy();
  });

  it('gives two module instances different sheet ids', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 2; i += 1) {
      await jest.isolateModulesAsync(async () => {
        jest.spyOn(TurboModuleRegistry, 'getEnforcing').mockImplementation(((
          name: string
        ) => {
          if (name === 'StripePayments') {
            return native;
          }
          return getEnforcing(name);
        }) as typeof TurboModuleRegistry.getEnforcing);
        const { createPaymentSheet: create } =
          require('../src') as typeof import('../src');
        await create(client(), paymentIntentOptions);
        const calls = native.initPaymentSheet.mock.calls;
        ids.push(calls[calls.length - 1][0].sheetId);
      });
    }

    expect(ids[0]).toEqual(expect.stringMatching(/^payment-sheet-/));
    expect(ids[1]).toEqual(expect.stringMatching(/^payment-sheet-/));
    expect(ids[0]).not.toBe(ids[1]);
  });
});

describe('createFlowController', () => {
  const option = { label: 'Visa •••• 4242', image: 'img' };

  it('loads with customFlow and a sheetId', async () => {
    native.initPaymentSheet.mockResolvedValueOnce({ paymentOption: option });
    const controller = await createFlowController(
      client(),
      paymentIntentOptions
    );

    expect(controller.status).toBe('ready');
    expect(controller.paymentOption).toEqual(option);
    const params = native.initPaymentSheet.mock.calls[0][0];
    expect(params.customFlow).toBe(true);
    expect(params.sheetId).toEqual(expect.any(String));
    await controller.destroy();
  });

  it('maps a selected present and keeps the option after cancel', async () => {
    const controller = await createFlowController(
      client(),
      paymentIntentOptions
    );
    native.presentPaymentSheet.mockResolvedValueOnce({
      paymentOption: option,
      didCancel: false,
    });
    await expect(controller.present()).resolves.toEqual({
      status: 'selected',
      paymentOption: option,
    });
    expect(controller.paymentOption).toEqual(option);

    native.presentPaymentSheet.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'Another sheet is on screen' },
    });
    await expect(controller.present()).resolves.toMatchObject({
      status: 'failed',
    });
    expect(controller.paymentOption).toEqual(option);

    native.presentPaymentSheet.mockResolvedValueOnce({
      paymentOption: option,
      didCancel: true,
    });
    await expect(controller.present()).resolves.toEqual({ status: 'canceled' });
    expect(controller.paymentOption).toEqual(option);

    native.presentPaymentSheet.mockResolvedValueOnce({
      error: {
        code: 'Canceled',
        message: 'The payment option selection flow has been canceled',
      },
    });
    await expect(controller.present()).resolves.toEqual({ status: 'canceled' });
    expect(controller.paymentOption).toBeNull();
    await controller.destroy();
  });

  it('refreshes paymentOption after update', async () => {
    const controller = await createFlowController(client(), intentOptions);
    native.initPaymentSheet.mockResolvedValueOnce({
      paymentOption: { label: 'Updated card', image: 'img2' },
    });
    await expect(
      controller.update({
        mode: {
          type: 'payment',
          amount: 2099,
          currencyCode: 'USD',
          captureMethod: 'Automatic' as PaymentSheet.CaptureMethod,
        },
      })
    ).resolves.toBe('succeeded');
    expect(controller.paymentOption).toEqual({
      label: 'Updated card',
      image: 'img2',
    });
    await controller.destroy();
  });

  it('confirms with the sheet id and stops a second confirm', async () => {
    const controller = await createFlowController(
      client(),
      paymentIntentOptions
    );
    let finish: (value: unknown) => void = () => undefined;
    native.confirmPaymentSheetPayment.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );

    const first = controller.confirm();
    const second = await controller.confirm();
    expect(second.status).toBe('failed');
    if (second.status === 'failed') {
      expect(second.error.message).toBe(
        'A payment confirmation is already in progress.'
      );
    }
    finish([]);
    await expect(first).resolves.toEqual({ status: 'completed' });
    expect(native.confirmPaymentSheetPayment).toHaveBeenCalledWith(
      native.initPaymentSheet.mock.calls[0][0].sheetId
    );
    expect(controller.status).toBe('destroyed');
    const again = await controller.confirm();
    expect(again.status).toBe('failed');
    if (again.status === 'failed') {
      expect(again.error.message).toBe(
        'This Payment Sheet already completed a payment. Create it again.'
      );
    }
  });

  it('replaces a Payment Sheet when a Flow Controller loads', async () => {
    const sheet = await createPaymentSheet(client(), paymentIntentOptions);
    native.initPaymentSheet.mockResolvedValueOnce({
      paymentOption: option,
    });
    const controller = await createFlowController(
      client(),
      paymentIntentOptions
    );

    expect(sheet.status).toBe('destroyed');
    const present = await sheet.present();
    expect(present.status).toBe('failed');
    if (present.status === 'failed') {
      expect(present.error.message).toBe(
        'A newer Payment Sheet replaced this one. Create it again.'
      );
    }
    expect(controller.status).toBe('ready');
    await controller.destroy();
  });

  it('returns failed when confirm runs after destroy', async () => {
    const controller = await createFlowController(
      client(),
      paymentIntentOptions
    );
    await controller.destroy();
    const result = await controller.confirm();
    expect(result.status).toBe('failed');
    if (result.status === 'failed') {
      expect(result.error.message).toBe('This Payment Sheet was destroyed.');
    }
  });
});

describe('resetPaymentSheetCustomer', () => {
  it('calls native with no client', async () => {
    await resetPaymentSheetCustomer();
    expect(native.resetPaymentSheetCustomer).toHaveBeenCalledWith();
  });

  it('throws when native returns an error', async () => {
    native.resetPaymentSheetCustomer.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'reset failed' },
    });

    await expect(resetPaymentSheetCustomer()).rejects.toMatchObject({
      code: 'Failed',
      message: 'reset failed',
    });
  });
});
