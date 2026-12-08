import {
  DeviceEventEmitter,
  Platform,
  TurboModuleRegistry,
} from 'react-native';
import {
  FailedError,
  StripeError,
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

function sheetSurfaceId(): string {
  const calls = native.initPaymentSheet.mock.calls;
  const params = calls[calls.length - 1]?.[0] as {
    confirmSurfaceId?: string;
  };
  if (typeof params?.confirmSurfaceId !== 'string') {
    throw new Error('missing confirmSurfaceId');
  }
  return params.confirmSurfaceId;
}

function emitSheetConfirm(payload: Record<string, unknown>): void {
  DeviceEventEmitter.emit('onConfirmHandlerCallback', {
    confirmSurfaceId: sheetSurfaceId(),
    confirmRequestId: 'req-sheet',
    ...payload,
  });
}

function emitSheetConfirmationToken(payload: Record<string, unknown>): void {
  DeviceEventEmitter.emit('onConfirmationTokenHandlerCallback', {
    confirmSurfaceId: sheetSurfaceId(),
    confirmRequestId: 'req-sheet',
    ...payload,
  });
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
    expect(native.initPaymentSheet).toHaveBeenCalledWith(
      {
        merchantDisplayName: 'Example Ltd.',
        paymentIntentClientSecret: secret,
        returnURL: 'myapp://stripe-redirect',
        appearance: { colors: { primary: '#fff' } },
        customFlow: false,
        confirmSurfaceId: expect.any(String),
        controllerId: expect.any(String),
      },
      resolveClientArgs(stripe)
    );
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
        confirmSurfaceId: expect.any(String),
        controllerId: expect.any(String),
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
        confirmSurfaceId: expect.any(String),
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
        confirmSurfaceId: expect.any(String),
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
    expect(native.presentPaymentSheet).toHaveBeenCalledWith({
      confirmSurfaceId: sheetSurfaceId(),
    });
    expect(sheet.status).toBe('ready');

    native.presentPaymentSheet.mockResolvedValueOnce({
      error: { code: 'Canceled', message: 'The payment has been canceled' },
    });
    await expect(sheet.present({ timeout: 50 })).resolves.toEqual({
      status: 'canceled',
    });
    expect(native.presentPaymentSheet).toHaveBeenCalledWith({
      timeout: 50,
      confirmSurfaceId: sheetSurfaceId(),
    });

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
    expect(native.initPaymentSheet).toHaveBeenCalledWith(
      {
        merchantDisplayName: 'Example Ltd.',
        paymentIntentClientSecret: secret,
        returnURL: 'myapp://stripe-redirect',
        customFlow: false,
        confirmSurfaceId: expect.any(String),
        controllerId: expect.any(String),
        applePay: { merchantCountryCode: 'US' },
        customPaymentMethodConfiguration: {
          initialSelectedCustomPaymentMethodId: 'cpmt_1',
        },
      },
      resolveClientArgs(client())
    );
  });

  it('throws a StripeError for a null client and leaves the live sheet ready', async () => {
    const sheet = await createPaymentSheet(client(), ready);
    let caught: unknown;
    try {
      await createPaymentSheet(null as unknown as StripeClient, ready);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(StripeError);
    expect(caught).not.toBeInstanceOf(TypeError);
    expect(caught).toMatchObject({
      code: 'Failed',
      message: 'A StripeClient is required.',
    });
    expect(native.initPaymentSheet).toHaveBeenCalledTimes(1);
    expect(sheet.status).toBe('ready');
    await expect(sheet.present()).resolves.toEqual({ status: 'completed' });
  });

  it('does not retire the live sheet when the next options are invalid', async () => {
    const sheet = await createPaymentSheet(client(), ready);
    await expect(
      createPaymentSheet(client(), { ...ready, merchantDisplayName: '' })
    ).rejects.toMatchObject({
      message: 'merchantDisplayName cannot be empty or null.',
    });
    expect(sheet.status).toBe('ready');
    expect(native.initPaymentSheet).toHaveBeenCalledTimes(1);
    await expect(sheet.present()).resolves.toEqual({ status: 'completed' });
  });

  it('keeps the previous sheet current when replacement init fails', async () => {
    const onConfirm = jest.fn(async () => ({
      clientSecret: 'pi_kept_secret_value',
    }));
    const mode = {
      type: 'payment' as const,
      amount: 100,
      currencyCode: 'usd',
      captureMethod: 'Automatic' as const,
    };
    const sheet = await createPaymentSheet(client(), {
      merchantDisplayName: 'Example Ltd.',
      returnURL: 'myapp://stripe-redirect',
      intent: { mode, onConfirm },
    });
    const surface = sheetSurfaceId();
    native.initPaymentSheet.mockRejectedValueOnce(new Error('second failed'));
    await expect(createPaymentSheet(client(), ready)).rejects.toMatchObject({
      message: 'second failed',
    });
    expect(sheet.status).toBe('ready');
    DeviceEventEmitter.emit('onConfirmHandlerCallback', {
      confirmSurfaceId: surface,
      confirmRequestId: 'req-sheet',
      paymentMethod: { id: 'pm_old' },
      shouldSavePaymentMethod: false,
    });
    await settled();
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      confirmRequestId: 'req-sheet',
      clientSecret: 'pi_kept_secret_value',
    });
    await expect(sheet.present()).resolves.toEqual({ status: 'completed' });
    expect(native.presentPaymentSheet).toHaveBeenCalledWith({
      confirmSurfaceId: surface,
    });
  });

  it('keeps the previous controller current until the next init resolves', async () => {
    const mode = {
      type: 'payment' as const,
      amount: 100,
      currencyCode: 'usd',
      captureMethod: 'Automatic' as const,
    };
    const first = await createFlowController(client(), {
      merchantDisplayName: 'Example Ltd.',
      returnURL: 'myapp://stripe-redirect',
      intent: { mode },
    });
    const surface = sheetSurfaceId();
    let finish: (value: { paymentOption?: undefined }) => void = () =>
      undefined;
    native.initPaymentSheet.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    const creating = createFlowController(client(), {
      merchantDisplayName: 'Example Ltd.',
      returnURL: 'myapp://stripe-redirect',
      intent: { mode },
    });
    await settled();
    expect(first.status).toBe('ready');
    await expect(first.present()).resolves.toEqual({ status: 'completed' });
    await expect(first.confirm()).resolves.toEqual({ status: 'completed' });
    expect(native.presentPaymentSheet).toHaveBeenCalledWith({
      confirmSurfaceId: surface,
    });
    expect(native.confirmPaymentSheetPayment).toHaveBeenCalledWith({
      confirmSurfaceId: surface,
    });
    finish({});
    const second = await creating;
    expect(first.status).toBe('destroyed');
    expect(second.status).toBe('ready');
  });

  it('does not let a slower create replace a newer payment sheet', async () => {
    let finishOlder: (value: object) => void = () => undefined;
    native.initPaymentSheet.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishOlder = resolve;
        })
    );
    const older = createPaymentSheet(client(), ready);
    const newer = await createPaymentSheet(client(), {
      ...ready,
      merchantDisplayName: 'Newer Ltd.',
    });
    const newerSurface = sheetSurfaceId();
    finishOlder({});
    await expect(older).rejects.toMatchObject({
      code: 'Failed',
      message: 'This Payment Sheet is no longer active.',
    });
    expect(newer.status).toBe('ready');
    await expect(newer.present()).resolves.toEqual({ status: 'completed' });
    expect(native.presentPaymentSheet).toHaveBeenCalledTimes(1);
    expect(native.presentPaymentSheet).toHaveBeenCalledWith({
      confirmSurfaceId: newerSurface,
    });
  });

  it('does not let a failed newer create make an older payment sheet current', async () => {
    const current = await createPaymentSheet(client(), ready);
    const surface = sheetSurfaceId();
    let finishOlder: (value: object) => void = () => undefined;
    native.initPaymentSheet.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishOlder = resolve;
        })
    );
    const older = createPaymentSheet(client(), {
      ...ready,
      merchantDisplayName: 'Older Ltd.',
    });
    native.initPaymentSheet.mockRejectedValueOnce(new Error('newer failed'));
    await expect(
      createPaymentSheet(client(), {
        ...ready,
        merchantDisplayName: 'Newer Ltd.',
      })
    ).rejects.toMatchObject({ message: 'newer failed' });
    finishOlder({});
    await expect(older).rejects.toMatchObject({
      code: 'Failed',
      message: 'This Payment Sheet is no longer active.',
    });
    expect(current.status).toBe('ready');
    await expect(current.present()).resolves.toEqual({ status: 'completed' });
    expect(native.presentPaymentSheet).toHaveBeenCalledTimes(1);
    expect(native.presentPaymentSheet).toHaveBeenCalledWith({
      confirmSurfaceId: surface,
    });
  });

  it('does not let a slower create replace a newer flow controller', async () => {
    const mode = {
      type: 'payment' as const,
      amount: 100,
      currencyCode: 'usd',
      captureMethod: 'Automatic' as const,
    };
    let finishOlder: (value: object) => void = () => undefined;
    native.initPaymentSheet.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishOlder = resolve;
        })
    );
    const older = createFlowController(client(), {
      merchantDisplayName: 'Older Ltd.',
      returnURL: 'myapp://stripe-redirect',
      intent: { mode },
    });
    native.initPaymentSheet.mockResolvedValueOnce({
      paymentOption: { label: 'Bank', image: 'bank' },
    });
    const newer = await createFlowController(client(), {
      merchantDisplayName: 'Newer Ltd.',
      returnURL: 'myapp://stripe-redirect',
      intent: { mode },
    });
    expect(newer.paymentOption).toEqual({ label: 'Bank', image: 'bank' });
    finishOlder({ paymentOption: { label: 'Card', image: 'card' } });
    await expect(older).rejects.toMatchObject({
      code: 'Failed',
      message: 'This Payment Sheet is no longer active.',
    });
    expect(newer.status).toBe('ready');
    expect(newer.paymentOption).toEqual({ label: 'Bank', image: 'bank' });
    await expect(newer.confirm()).resolves.toEqual({ status: 'completed' });
    expect(native.confirmPaymentSheetPayment).toHaveBeenCalledTimes(1);
    expect(native.confirmPaymentSheetPayment).toHaveBeenCalledWith({
      confirmSurfaceId: sheetSurfaceId(),
    });
  });

  it('sends a new controllerId for each create and reuses it when updating', async () => {
    const mode = {
      type: 'payment' as const,
      amount: 100,
      currencyCode: 'usd',
      captureMethod: 'Automatic' as const,
    };
    await createPaymentSheet(client(), ready);
    const controller = await createFlowController(client(), {
      merchantDisplayName: 'Example Ltd.',
      returnURL: 'myapp://stripe-redirect',
      intent: { mode },
    });
    const calls = native.initPaymentSheet.mock.calls as Array<
      [Record<string, unknown>]
    >;
    const firstId = calls[0]?.[0]?.controllerId;
    const secondId = calls[1]?.[0]?.controllerId;
    const secondSurface = calls[1]?.[0]?.confirmSurfaceId;
    expect(firstId).toEqual(expect.any(String));
    expect(secondId).toEqual(expect.any(String));
    expect(firstId).not.toBe(secondId);
    expect(calls[0]?.[0]?.confirmSurfaceId).not.toBe(secondSurface);
    await controller.update({
      mode: { ...mode, amount: 250 },
    });
    expect(native.initPaymentSheet).toHaveBeenLastCalledWith(
      expect.objectContaining({
        controllerId: secondId,
        confirmSurfaceId: secondSurface,
        customFlow: true,
      }),
      resolveClientArgs(client())
    );
  });

  it('rethrows client_mismatch from a create that lost the generation race', async () => {
    let finishOlder: (value: object) => void = () => undefined;
    native.initPaymentSheet.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishOlder = resolve;
        })
    );
    const older = createPaymentSheet(client(), ready);
    const newer = await createPaymentSheet(client(), {
      ...ready,
      merchantDisplayName: 'Newer Ltd.',
    });
    finishOlder({
      error: {
        code: 'Failed',
        stripeErrorCode: 'client_mismatch',
        message: 'Payment Sheet was created with a different client.',
      },
    });
    await expect(older).rejects.toMatchObject({
      code: 'Failed',
      stripeErrorCode: 'client_mismatch',
      message: 'Payment Sheet was created with a different client.',
    });
    expect(newer.status).toBe('ready');
    await expect(newer.present()).resolves.toEqual({ status: 'completed' });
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
    expect(native.initPaymentSheet).toHaveBeenCalledWith(
      {
        merchantDisplayName: 'Example Ltd.',
        returnURL: 'myapp://stripe-redirect',
        customFlow: true,
        confirmSurfaceId: expect.any(String),
        controllerId: expect.any(String),
        intentConfiguration: {
          mode: {
            type: 'payment',
            amount: 1099,
            currencyCode: 'usd',
            captureMethod: 'Automatic',
          },
          confirmHandler: true,
        },
      },
      resolveClientArgs(stripe)
    );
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

    emitSheetConfirm({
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
      confirmRequestId: 'req-sheet',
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
    emitSheetConfirm({
      paymentMethod: { id: 'pm_123' },
      shouldSavePaymentMethod: false,
    });
    await settled();
    emitSheetConfirm({
      paymentMethod: { id: 'pm_123' },
      shouldSavePaymentMethod: false,
    });
    await settled();
    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      confirmRequestId: 'req-sheet',
      error: {
        code: 'Failed',
        message: 'Missing client secret',
        localizedMessage: 'Missing client secret',
      },
    });
    emitSheetConfirm({
      paymentMethod: { id: 'pm_123' },
      shouldSavePaymentMethod: 0,
    });
    await settled();
    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      confirmRequestId: 'req-sheet',
      error: {
        code: 'Failed',
        message: 'server down',
        localizedMessage: 'server down',
      },
    });
    emitSheetConfirm({
      paymentMethod: { id: 'pm_123' },
    });
    await settled();
    expect(native.intentCreationCallback).toHaveBeenLastCalledWith({
      confirmRequestId: 'req-sheet',
      error: {
        code: 'Failed',
        message: 'The operation failed',
        localizedMessage: 'The operation failed',
      },
    });
    await controller.destroy();
    native.intentCreationCallback.mockClear();
    emitSheetConfirm({
      paymentMethod: { id: 'pm_123' },
      shouldSavePaymentMethod: true,
    });
    await settled();
    expect(onConfirm).toHaveBeenCalledTimes(4);
    expect(native.intentCreationCallback).toHaveBeenCalledTimes(1);
    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      confirmRequestId: 'req-sheet',
      error: {
        code: 'Failed',
        message: 'This Payment Sheet is no longer active.',
        localizedMessage: 'This Payment Sheet is no longer active.',
      },
    });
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
        confirmSurfaceId: expect.any(String),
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
    emitSheetConfirm({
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
      confirmRequestId: 'req-sheet',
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
    emitSheetConfirmationToken({
      confirmationToken: { id: 'ct_123' },
    });
    await settled();
    expect(confirmationTokenConfirmHandler).toHaveBeenCalledWith(
      { id: 'ct_123' },
      expect.any(Function)
    );
    expect(native.confirmationTokenCreationCallback).toHaveBeenCalledWith({
      confirmRequestId: 'req-sheet',
      error: {
        code: 'Failed',
        message: 'token failed',
        localizedMessage: 'token failed',
      },
    });
  });

  it('ignores a confirm event owned by another surface', async () => {
    const onConfirm = jest.fn(async () => ({
      clientSecret: 'pi_sheet_secret_value',
    }));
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
        onConfirm,
      },
    });
    DeviceEventEmitter.emit('onConfirmHandlerCallback', {
      confirmSurfaceId: 'embedded-other',
      confirmRequestId: 'req-other',
      paymentMethod: { id: 'pm_other' },
      shouldSavePaymentMethod: false,
    });
    await settled();
    expect(onConfirm).not.toHaveBeenCalled();
    expect(native.intentCreationCallback).not.toHaveBeenCalled();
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
    expect(native.initPaymentSheet).toHaveBeenCalledWith(
      {
        merchantDisplayName: 'Example Ltd.',
        returnURL: 'myapp://stripe-redirect',
        customFlow: false,
        confirmSurfaceId: expect.any(String),
        controllerId: expect.any(String),
        intentConfiguration: {
          mode: {
            type: 'payment',
            amount: 100,
            currencyCode: 'usd',
            captureMethod: 'Automatic',
          },
          onBehalfOf: 'acct_1',
        },
      },
      resolveClientArgs(client())
    );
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
    expect(native.initPaymentSheet).toHaveBeenLastCalledWith(
      {
        merchantDisplayName: 'Example Ltd.',
        returnURL: 'myapp://stripe-redirect',
        customFlow: true,
        confirmSurfaceId: expect.any(String),
        controllerId: expect.any(String),
        intentConfiguration: {
          mode: {
            type: 'payment',
            amount: 250,
            currencyCode: 'usd',
            captureMethod: 'Automatic',
          },
          confirmHandler: true,
        },
      },
      resolveClientArgs(client())
    );
    emitSheetConfirm({
      paymentMethod: { id: 'pm_123' },
      shouldSavePaymentMethod: true,
    });
    await settled();
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();

    await controller.update({ onConfirm: second });
    emitSheetConfirm({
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
      confirmRequestId: 'req-sheet',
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
    emitSheetConfirm({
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
      confirmSurfaceId: sheetSurfaceId(),
    });
    expect(native.configureOrderTracking).toHaveBeenCalledWith(
      'type',
      'order',
      'https://example.com',
      'token'
    );
    expect(setOrderTracking).toHaveBeenCalledWith(expect.any(Function));
  });

  it('ignores a custom payment method event owned by another surface', async () => {
    const confirmCustomPaymentMethodCallback = jest.fn(
      (_method, _billing, done) => {
        done({ status: 'completed' });
      }
    );
    await createPaymentSheet(client(), {
      ...ready,
      customPaymentMethodConfiguration: { confirmCustomPaymentMethodCallback },
    });
    const surface = sheetSurfaceId();
    DeviceEventEmitter.emit('onCustomPaymentMethodConfirmHandlerCallback', {
      confirmSurfaceId: 'embedded-other',
      customPaymentMethod: { id: 'cpmt_other' },
      billingDetails: { name: 'Bea' },
    });
    DeviceEventEmitter.emit('onCustomPaymentMethodConfirmHandlerCallback', {
      confirmSurfaceId: surface,
      customPaymentMethod: { id: 'cpmt_sheet' },
      billingDetails: { name: 'Ada' },
    });
    await settled();
    expect(confirmCustomPaymentMethodCallback).toHaveBeenCalledTimes(1);
    expect(confirmCustomPaymentMethodCallback).toHaveBeenCalledWith(
      { id: 'cpmt_sheet' },
      { name: 'Ada' },
      expect.any(Function)
    );
    expect(native.customPaymentMethodResultCallback).toHaveBeenCalledWith({
      status: 'completed',
      confirmSurfaceId: surface,
    });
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

  it('throws a StripeError for a null client and leaves the live flow ready', async () => {
    const flow = await createFlowController(client(), {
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
    let caught: unknown;
    try {
      await createFlowController(null as unknown as StripeClient, {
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
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(StripeError);
    expect(caught).not.toBeInstanceOf(TypeError);
    expect(caught).toMatchObject({
      code: 'Failed',
      message: 'A StripeClient is required.',
    });
    expect(native.initPaymentSheet).toHaveBeenCalledTimes(1);
    expect(flow.status).toBe('ready');
  });

  it('keeps the previous controller current when replacement init fails', async () => {
    const onConfirm = jest.fn(async () => ({
      clientSecret: 'pi_kept_secret_value',
    }));
    const mode = {
      type: 'payment' as const,
      amount: 100,
      currencyCode: 'usd',
      captureMethod: 'Automatic' as const,
    };
    const controller = await createFlowController(client(), {
      merchantDisplayName: 'Example Ltd.',
      returnURL: 'myapp://stripe-redirect',
      intent: { mode, onConfirm },
    });
    const surface = sheetSurfaceId();
    native.initPaymentSheet.mockRejectedValueOnce(new Error('second failed'));
    await expect(
      createFlowController(client(), {
        merchantDisplayName: 'Example Ltd.',
        returnURL: 'myapp://stripe-redirect',
        intent: { mode },
      })
    ).rejects.toMatchObject({ message: 'second failed' });
    expect(controller.status).toBe('ready');
    DeviceEventEmitter.emit('onConfirmHandlerCallback', {
      confirmSurfaceId: surface,
      confirmRequestId: 'req-sheet',
      paymentMethod: { id: 'pm_old' },
      shouldSavePaymentMethod: true,
    });
    await settled();
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      confirmRequestId: 'req-sheet',
      clientSecret: 'pi_kept_secret_value',
    });
    await expect(controller.confirm()).resolves.toEqual({
      status: 'completed',
    });
  });

  it('retires the previous controller so only the live listener answers', async () => {
    const firstConfirm = jest.fn(async () => ({
      clientSecret: 'pi_first_secret_aaa',
    }));
    const secondConfirm = jest.fn(async () => ({
      clientSecret: 'pi_second_secret_bbb',
    }));
    const mode = {
      type: 'payment' as const,
      amount: 100,
      currencyCode: 'usd',
      captureMethod: 'Automatic' as const,
    };
    const first = await createFlowController(client(), {
      merchantDisplayName: 'Example Ltd.',
      returnURL: 'myapp://stripe-redirect',
      intent: { mode, onConfirm: firstConfirm },
    });
    const second = await createPaymentSheet(client(), {
      merchantDisplayName: 'Example Ltd.',
      returnURL: 'myapp://stripe-redirect',
      intent: { mode, onConfirm: secondConfirm },
    });
    expect(first.status).toBe('destroyed');
    expect(second.status).toBe('ready');
    await expect(first.present()).rejects.toMatchObject({
      code: 'Failed',
      message: 'This Payment Sheet has been destroyed.',
    });
    await expect(first.confirm()).rejects.toMatchObject({
      message: 'This Payment Sheet has been destroyed.',
    });
    await expect(first.update({ mode })).rejects.toMatchObject({
      message: 'This Payment Sheet has been destroyed.',
    });
    expect(native.presentPaymentSheet).not.toHaveBeenCalled();
    expect(native.confirmPaymentSheetPayment).not.toHaveBeenCalled();
    expect(native.initPaymentSheet).toHaveBeenCalledTimes(2);

    emitSheetConfirm({
      paymentMethod: { id: 'pm_live' },
      shouldSavePaymentMethod: true,
    });
    await settled();
    expect(firstConfirm).not.toHaveBeenCalled();
    expect(secondConfirm).toHaveBeenCalledWith({
      type: 'paymentMethod',
      paymentMethod: { id: 'pm_live' },
      shouldSavePaymentMethod: true,
    });
    expect(native.intentCreationCallback).toHaveBeenCalledTimes(1);
    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      confirmRequestId: 'req-sheet',
      clientSecret: 'pi_second_secret_bbb',
    });
    await expect(second.present()).resolves.toEqual({ status: 'completed' });
    expect(native.presentPaymentSheet).toHaveBeenCalledTimes(1);
  });

  it('answers native when onConfirm or confirmHandler throws synchronously', async () => {
    const onConfirm = jest.fn(() => {
      throw new Error('sync confirm');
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
        onConfirm,
      },
    });
    emitSheetConfirm({
      paymentMethod: { id: 'pm_sync' },
      shouldSavePaymentMethod: false,
    });
    await settled();
    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      confirmRequestId: 'req-sheet',
      error: {
        code: 'Failed',
        message: 'sync confirm',
        localizedMessage: 'sync confirm',
      },
    });

    const confirmHandler = jest.fn(() => {
      throw 'nope';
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
        confirmHandler,
      },
    });
    native.intentCreationCallback.mockClear();
    emitSheetConfirm({
      paymentMethod: { id: 'pm_handler' },
      shouldSavePaymentMethod: true,
    });
    await settled();
    expect(confirmHandler).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(native.intentCreationCallback).toHaveBeenCalledTimes(1);
    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      confirmRequestId: 'req-sheet',
      error: {
        code: 'Failed',
        message: 'The operation failed',
        localizedMessage: 'The operation failed',
      },
    });
  });

  it('calls intentCreationCallback when a confirm handler resolves after destroy', async () => {
    let resolveConfirm: (value: { clientSecret: string }) => void = () =>
      undefined;
    const onConfirm = jest.fn(
      () =>
        new Promise<{ clientSecret: string }>((resolve) => {
          resolveConfirm = resolve;
        })
    );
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
    emitSheetConfirm({
      paymentMethod: { id: 'pm_late' },
      shouldSavePaymentMethod: false,
    });
    expect(onConfirm).toHaveBeenCalledTimes(1);
    await controller.destroy();
    resolveConfirm({ clientSecret: 'pi_late_secret_value' });
    await settled();
    expect(native.intentCreationCallback).toHaveBeenCalledTimes(1);
    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      confirmRequestId: 'req-sheet',
      error: {
        code: 'Failed',
        message: 'This Payment Sheet is no longer active.',
        localizedMessage: 'This Payment Sheet is no longer active.',
      },
    });
  });

  it('calls intentCreationCallback when a confirm event arrives after destroy', async () => {
    const onConfirm = jest.fn(async () => ({
      clientSecret: 'pi_after_destroy_secret_value',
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
    const surface = sheetSurfaceId();
    await controller.destroy();
    DeviceEventEmitter.emit('onConfirmHandlerCallback', {
      confirmSurfaceId: surface,
      confirmRequestId: 'req-after-destroy',
      paymentMethod: { id: 'pm_after_destroy' },
      shouldSavePaymentMethod: false,
    });
    await settled();
    expect(onConfirm).not.toHaveBeenCalled();
    expect(native.intentCreationCallback).toHaveBeenCalledTimes(1);
    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      confirmRequestId: 'req-after-destroy',
      error: {
        code: 'Failed',
        message: 'This Payment Sheet is no longer active.',
        localizedMessage: 'This Payment Sheet is no longer active.',
      },
    });
    DeviceEventEmitter.emit('onConfirmHandlerCallback', {
      confirmSurfaceId: 'payment-sheet-other',
      confirmRequestId: 'req-other-surface',
      paymentMethod: { id: 'pm_other' },
      shouldSavePaymentMethod: false,
    });
    await settled();
    expect(native.intentCreationCallback).toHaveBeenCalledTimes(1);
  });

  it('answers native when a confirmation token handler throws synchronously', async () => {
    const confirmationTokenConfirmHandler = jest.fn(() => {
      throw new Error('sync token');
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
        confirmationTokenConfirmHandler,
      },
    });
    emitSheetConfirmationToken({
      confirmationToken: { id: 'ct_sync' },
    });
    await settled();
    expect(confirmationTokenConfirmHandler).toHaveBeenCalledTimes(1);
    expect(native.confirmationTokenCreationCallback).toHaveBeenCalledTimes(1);
    expect(native.confirmationTokenCreationCallback).toHaveBeenCalledWith({
      confirmRequestId: 'req-sheet',
      error: {
        code: 'Failed',
        message: 'sync token',
        localizedMessage: 'sync token',
      },
    });
  });

  it('throws client_mismatch from update instead of returning failed', async () => {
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
    native.initPaymentSheet.mockResolvedValueOnce({
      error: {
        code: 'Failed',
        stripeErrorCode: 'client_mismatch',
        message: 'Payment Sheet was created with a different client.',
      },
    });
    await expect(
      controller.update({
        mode: {
          type: 'payment',
          amount: 2,
          currencyCode: 'usd',
          captureMethod: 'Automatic',
        },
      })
    ).rejects.toMatchObject({
      code: 'Failed',
      stripeErrorCode: 'client_mismatch',
      message: 'Payment Sheet was created with a different client.',
    });
    expect(controller.status).toBe('ready');
  });

  it('keeps the payment option returned by update', async () => {
    native.initPaymentSheet.mockResolvedValueOnce({
      paymentOption: { label: 'Card', image: 'img' },
    });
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
    expect(controller.paymentOption).toEqual({ label: 'Card', image: 'img' });
    native.initPaymentSheet.mockResolvedValueOnce({
      paymentOption: { label: 'Visa', image: 'visa' },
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
    expect(controller.paymentOption).toEqual({ label: 'Visa', image: 'visa' });
    expect(native.initPaymentSheet).toHaveBeenLastCalledWith(
      expect.objectContaining({
        customFlow: true,
        confirmSurfaceId: expect.any(String),
        intentConfiguration: expect.objectContaining({
          mode: {
            type: 'payment',
            amount: 250,
            currencyCode: 'usd',
            captureMethod: 'Automatic',
          },
        }),
      }),
      resolveClientArgs(client())
    );
  });

  it('clears the payment option when update returns none', async () => {
    native.initPaymentSheet.mockResolvedValueOnce({
      paymentOption: { label: 'Card', image: 'img' },
    });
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
    expect(controller.paymentOption).toEqual({ label: 'Card', image: 'img' });
    native.initPaymentSheet.mockResolvedValueOnce({});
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
    expect(controller.paymentOption).toBeUndefined();
  });

  it('returns confirm listener counts to the starting count after repeated create and destroy', async () => {
    const events = [
      'onConfirmHandlerCallback',
      'onConfirmationTokenHandlerCallback',
      'onCustomPaymentMethodConfirmHandlerCallback',
    ];
    const mode = {
      type: 'payment' as const,
      amount: 100,
      currencyCode: 'usd',
      captureMethod: 'Automatic' as const,
    };
    const warm = await createFlowController(client(), {
      merchantDisplayName: 'Example Ltd.',
      returnURL: 'myapp://stripe-redirect',
      intent: {
        mode,
        onConfirm: async () => ({ clientSecret: 'pi_warm_secret_aaa' }),
      },
    });
    await warm.destroy();
    const baseline = events.map((event) =>
      DeviceEventEmitter.listenerCount(event)
    );
    for (let cycle = 0; cycle < 4; cycle += 1) {
      const controller = await createFlowController(client(), {
        merchantDisplayName: 'Example Ltd.',
        returnURL: 'myapp://stripe-redirect',
        intent: {
          mode,
          onConfirm: async () => ({ clientSecret: 'pi_cycle_secret_aaa' }),
        },
      });
      await controller.destroy();
    }
    events.forEach((event, index) => {
      expect(DeviceEventEmitter.listenerCount(event)).toBe(baseline[index]);
    });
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
