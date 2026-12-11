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
  createEmbeddedPaymentElement,
  createFlowController,
  createPaymentSheet,
  resetPaymentSheetCustomer,
} from '../src';
import type {
  CreateEmbeddedPaymentElementOptions,
  CreatePaymentSheetOptions,
} from '../src';

const getEnforcing = TurboModuleRegistry.getEnforcing.bind(TurboModuleRegistry);

const native = {
  createEmbeddedPaymentElement: jest.fn(),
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

function paymentMode(amount = 100) {
  return {
    type: 'payment' as const,
    amount,
    currencyCode: 'usd',
    captureMethod: 'Automatic' as const,
  };
}

const SHEET_INACTIVE_ERROR = {
  code: 'Failed',
  message: 'This Payment Sheet is no longer active.',
  localizedMessage: 'This Payment Sheet is no longer active.',
};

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

type OrderTrackingCompletion = (
  orderTypeIdentifier: string,
  orderIdentifier: string,
  webServiceUrl: string,
  authenticationToken: string
) => void;

const embeddedReady: CreateEmbeddedPaymentElementOptions = {
  merchantDisplayName: 'Example Ltd.',
  returnURL: 'myapp://stripe-redirect',
  intent: { mode: paymentMode(), onConfirm: jest.fn() },
};

function embeddedSurfaceId(): string {
  const calls = native.createEmbeddedPaymentElement.mock.calls;
  const configuration = calls[calls.length - 1]?.[1] as {
    confirmSurfaceId?: string;
  };
  if (typeof configuration?.confirmSurfaceId !== 'string') {
    throw new Error('missing confirmSurfaceId');
  }
  return configuration.confirmSurfaceId;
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
  native.createEmbeddedPaymentElement.mockResolvedValue(null);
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
  // Retired payment responders stay registered for the process lifetime.
  // Clearing payment events would drop them while retiredPaymentSubs stays set.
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

  it('forwards apple pay fields and a boolean order-tracking marker', async () => {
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
        applePay: { merchantCountryCode: 'US', setOrderTracking: true },
        customPaymentMethodConfiguration: {
          initialSelectedCustomPaymentMethodId: 'cpmt_1',
        },
      },
      resolveClientArgs(client())
    );
  });

  it('omits the order-tracking marker when no callback is passed', async () => {
    await createPaymentSheet(client(), {
      ...ready,
      applePay: { merchantCountryCode: 'US' },
    });
    const params = native.initPaymentSheet.mock.calls[0][0] as {
      applePay: Record<string, unknown>;
    };
    expect(params.applePay).toEqual({ merchantCountryCode: 'US' });
    expect(params.applePay).not.toHaveProperty('setOrderTracking');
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
    const mode = paymentMode();
    const sheetClient = createStripeClient({
      publishableKey: 'pk_sheet_a',
      stripeAccountId: 'acct_a',
    });
    const flowClient = createStripeClient({
      publishableKey: 'pk_flow_b',
      stripeAccountId: 'acct_b',
    });
    await createPaymentSheet(sheetClient, ready);
    const controller = await createFlowController(flowClient, {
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
    expect(native.initPaymentSheet).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ customFlow: false }),
      { publishableKey: 'pk_sheet_a', stripeAccountId: 'acct_a' }
    );
    await controller.update({
      mode: { ...mode, amount: 250 },
    });
    expect(native.initPaymentSheet).toHaveBeenLastCalledWith(
      expect.objectContaining({
        controllerId: secondId,
        confirmSurfaceId: secondSurface,
        customFlow: true,
      }),
      { publishableKey: 'pk_flow_b', stripeAccountId: 'acct_b' }
    );
  });

  it('does not repeat controller ids when the module is evaluated again', async () => {
    async function firstControllerId(): Promise<unknown> {
      let controllerId: unknown;
      await jest.isolateModulesAsync(async () => {
        const reactNative: typeof import('react-native') = require('react-native');
        jest
          .spyOn(reactNative.TurboModuleRegistry, 'getEnforcing')
          .mockImplementation(((name: string) => {
            if (name === 'StripePayments') {
              return native;
            }
            return getEnforcing(name);
          }) as typeof TurboModuleRegistry.getEnforcing);
        native.initPaymentSheet.mockClear();
        native.initPaymentSheet.mockResolvedValueOnce({});
        const core = require('@stripe/react-native-core');
        const payments = require('../src');
        await payments.createPaymentSheet(
          core.createStripeClient({ publishableKey: 'pk_test_sheet' }),
          ready
        );
        expect(native.initPaymentSheet).toHaveBeenCalledTimes(1);
        controllerId = native.initPaymentSheet.mock.calls[0]?.[0]?.controllerId;
      });
      return controllerId;
    }

    const first = await firstControllerId();
    const second = await firstControllerId();
    expect(first).toEqual(expect.any(String));
    expect(second).toEqual(expect.any(String));
    expect(first).not.toBe(second);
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

  it('keeps the order-tracking marker on create and update', async () => {
    const controller = await createFlowController(client(), {
      merchantDisplayName: 'Example Ltd.',
      returnURL: 'myapp://stripe-redirect',
      applePay: { merchantCountryCode: 'US', setOrderTracking: jest.fn() },
      intent: { mode: paymentMode(), onConfirm: jest.fn() },
    });
    await expect(controller.update({ mode: paymentMode(200) })).resolves.toBe(
      'succeeded'
    );
    expect(native.initPaymentSheet).toHaveBeenCalledTimes(2);
    for (const [params] of native.initPaymentSheet.mock.calls) {
      expect(params).toMatchObject({
        customFlow: true,
        applePay: { merchantCountryCode: 'US', setOrderTracking: true },
      });
    }
    expect(native.initPaymentSheet.mock.calls[1][0]).toMatchObject({
      intentConfiguration: { mode: { amount: 200 } },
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
    expect(native.initPaymentSheet.mock.calls[0][0]).toMatchObject({
      applePay: { setOrderTracking: true },
    });
    DeviceEventEmitter.emit('onCustomPaymentMethodConfirmHandlerCallback', {
      customPaymentMethod: { id: 'cpmt_1' },
      billingDetails: { name: 'Ada' },
    });
    DeviceEventEmitter.emit('onOrderTrackingCallback', {
      confirmSurfaceId: sheetSurfaceId(),
    });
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

  it('answers native when a custom payment method handler throws synchronously', async () => {
    const confirmCustomPaymentMethodCallback = jest.fn(() => {
      throw new Error('sync custom');
    });
    await createPaymentSheet(client(), {
      ...ready,
      customPaymentMethodConfiguration: { confirmCustomPaymentMethodCallback },
    });
    const surface = sheetSurfaceId();
    DeviceEventEmitter.emit('onCustomPaymentMethodConfirmHandlerCallback', {
      confirmSurfaceId: surface,
      customPaymentMethod: { id: 'cpmt_sync' },
      billingDetails: { name: 'Ada' },
    });
    await settled();
    expect(confirmCustomPaymentMethodCallback).toHaveBeenCalledTimes(1);
    expect(native.customPaymentMethodResultCallback).toHaveBeenCalledTimes(1);
    expect(native.customPaymentMethodResultCallback).toHaveBeenCalledWith({
      status: 'failed',
      error: 'sync custom',
      confirmSurfaceId: surface,
    });

    const stringHandler = jest.fn(() => {
      throw 'nope';
    });
    await createPaymentSheet(client(), {
      ...ready,
      customPaymentMethodConfiguration: {
        confirmCustomPaymentMethodCallback: stringHandler,
      },
    });
    const stringSurface = sheetSurfaceId();
    native.customPaymentMethodResultCallback.mockClear();
    DeviceEventEmitter.emit('onCustomPaymentMethodConfirmHandlerCallback', {
      confirmSurfaceId: stringSurface,
      customPaymentMethod: { id: 'cpmt_string' },
    });
    await settled();
    expect(stringHandler).toHaveBeenCalledTimes(1);
    expect(confirmCustomPaymentMethodCallback).toHaveBeenCalledTimes(1);
    expect(native.customPaymentMethodResultCallback).toHaveBeenCalledTimes(1);
    expect(native.customPaymentMethodResultCallback).toHaveBeenCalledWith({
      status: 'failed',
      error: 'The operation failed',
      confirmSurfaceId: stringSurface,
    });
  });

  it('sends one result when a custom payment method handler answers and then throws', async () => {
    const confirmCustomPaymentMethodCallback = jest.fn(
      (_method, _billing, done) => {
        done({ status: 'completed' });
        throw new Error('after answer');
      }
    );
    await createPaymentSheet(client(), {
      ...ready,
      customPaymentMethodConfiguration: { confirmCustomPaymentMethodCallback },
    });
    const surface = sheetSurfaceId();
    DeviceEventEmitter.emit('onCustomPaymentMethodConfirmHandlerCallback', {
      confirmSurfaceId: surface,
      customPaymentMethod: { id: 'cpmt_answered' },
      billingDetails: { name: 'Ada' },
    });
    await settled();
    expect(confirmCustomPaymentMethodCallback).toHaveBeenCalledTimes(1);
    expect(native.customPaymentMethodResultCallback).toHaveBeenCalledTimes(1);
    expect(native.customPaymentMethodResultCallback).toHaveBeenCalledWith({
      status: 'completed',
      confirmSurfaceId: surface,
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

  it('answers a superseded confirmation-token surface with SHEET_INACTIVE', async () => {
    let finish: (result: { clientSecret: string }) => void = () => undefined;
    const confirmationTokenConfirmHandler = jest.fn((_token, callback) => {
      finish = callback;
    });
    const first = await createFlowController(client(), {
      merchantDisplayName: 'Example Ltd.',
      returnURL: 'myapp://stripe-redirect',
      intent: {
        mode: paymentMode(),
        confirmationTokenConfirmHandler,
      },
    });
    const surface = sheetSurfaceId();
    emitSheetConfirmationToken({
      confirmationToken: { id: 'ct_live' },
    });
    expect(confirmationTokenConfirmHandler).toHaveBeenCalledTimes(1);
    const replacement = jest.fn();
    const second = await createPaymentSheet(client(), {
      merchantDisplayName: 'Example Ltd.',
      returnURL: 'myapp://stripe-redirect',
      intent: {
        mode: paymentMode(),
        confirmationTokenConfirmHandler: replacement,
      },
    });
    expect(first.status).toBe('destroyed');
    finish({ clientSecret: 'pi_token_late_secret_value' });
    await settled();
    expect(replacement).not.toHaveBeenCalled();
    expect(native.confirmationTokenCreationCallback).toHaveBeenCalledWith({
      confirmRequestId: 'req-sheet',
      error: SHEET_INACTIVE_ERROR,
    });
    native.confirmationTokenCreationCallback.mockClear();
    DeviceEventEmitter.emit('onConfirmationTokenHandlerCallback', {
      confirmSurfaceId: surface,
      confirmRequestId: 'req-token-retired',
      confirmationToken: { id: 'ct_retired' },
    });
    await settled();
    expect(confirmationTokenConfirmHandler).toHaveBeenCalledTimes(1);
    expect(replacement).not.toHaveBeenCalled();
    expect(native.confirmationTokenCreationCallback).toHaveBeenCalledTimes(1);
    expect(native.confirmationTokenCreationCallback).toHaveBeenCalledWith({
      confirmRequestId: 'req-token-retired',
      error: SHEET_INACTIVE_ERROR,
    });
    expect(second.status).toBe('ready');
  });

  it('fails a superseded custom payment method with SHEET_INACTIVE', async () => {
    let finish: (result: { status: 'completed' }) => void = () => undefined;
    const confirmCustomPaymentMethodCallback = jest.fn(
      (_method, _billing, done) => {
        finish = done;
      }
    );
    const first = await createPaymentSheet(client(), {
      ...ready,
      customPaymentMethodConfiguration: {
        confirmCustomPaymentMethodCallback,
      },
    });
    const surface = sheetSurfaceId();
    DeviceEventEmitter.emit('onCustomPaymentMethodConfirmHandlerCallback', {
      confirmSurfaceId: surface,
      customPaymentMethod: { id: 'cpmt_live' },
      billingDetails: { name: 'Ada' },
    });
    expect(confirmCustomPaymentMethodCallback).toHaveBeenCalledTimes(1);
    const replacement = jest.fn();
    const second = await createPaymentSheet(client(), {
      ...ready,
      customPaymentMethodConfiguration: {
        confirmCustomPaymentMethodCallback: replacement,
      },
    });
    expect(first.status).toBe('destroyed');
    finish({ status: 'completed' });
    await settled();
    expect(replacement).not.toHaveBeenCalled();
    expect(native.customPaymentMethodResultCallback).toHaveBeenCalledWith({
      status: 'failed',
      error: 'This Payment Sheet is no longer active.',
      confirmSurfaceId: surface,
    });
    native.customPaymentMethodResultCallback.mockClear();
    DeviceEventEmitter.emit('onCustomPaymentMethodConfirmHandlerCallback', {
      confirmSurfaceId: surface,
      customPaymentMethod: { id: 'cpmt_retired' },
      billingDetails: null,
    });
    await settled();
    expect(confirmCustomPaymentMethodCallback).toHaveBeenCalledTimes(1);
    expect(replacement).not.toHaveBeenCalled();
    expect(native.customPaymentMethodResultCallback).toHaveBeenCalledTimes(1);
    expect(native.customPaymentMethodResultCallback).toHaveBeenCalledWith({
      status: 'failed',
      error: 'This Payment Sheet is no longer active.',
      confirmSurfaceId: surface,
    });
    expect(second.status).toBe('ready');
  });

  it('answers a superseded legacy confirmHandler with SHEET_INACTIVE', async () => {
    let finish: (result: { clientSecret: string }) => void = () => undefined;
    const confirmHandler = jest.fn((_paymentMethod, _shouldSave, callback) => {
      finish = callback;
    });
    const first = await createFlowController(client(), {
      merchantDisplayName: 'Example Ltd.',
      returnURL: 'myapp://stripe-redirect',
      intent: {
        mode: paymentMode(),
        confirmHandler,
      },
    });
    const surface = sheetSurfaceId();
    emitSheetConfirm({
      paymentMethod: { id: 'pm_legacy' },
      shouldSavePaymentMethod: false,
    });
    expect(confirmHandler).toHaveBeenCalledTimes(1);
    const replacement = jest.fn(async () => ({
      clientSecret: 'pi_second_secret_bbb',
    }));
    const second = await createPaymentSheet(client(), {
      merchantDisplayName: 'Example Ltd.',
      returnURL: 'myapp://stripe-redirect',
      intent: {
        mode: paymentMode(),
        onConfirm: replacement,
      },
    });
    expect(first.status).toBe('destroyed');
    finish({ clientSecret: 'pi_from_handler_secret_value' });
    await settled();
    expect(replacement).not.toHaveBeenCalled();
    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      confirmRequestId: 'req-sheet',
      error: SHEET_INACTIVE_ERROR,
    });
    native.intentCreationCallback.mockClear();
    DeviceEventEmitter.emit('onConfirmHandlerCallback', {
      confirmSurfaceId: surface,
      confirmRequestId: 'req-legacy-retired',
      paymentMethod: { id: 'pm_legacy_retired' },
      shouldSavePaymentMethod: true,
    });
    await settled();
    expect(confirmHandler).toHaveBeenCalledTimes(1);
    expect(replacement).not.toHaveBeenCalled();
    expect(native.intentCreationCallback).toHaveBeenCalledTimes(1);
    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      confirmRequestId: 'req-legacy-retired',
      error: SHEET_INACTIVE_ERROR,
    });
    expect(second.status).toBe('ready');
  });

  it('releases order tracking with empty values when the sheet is destroyed after the event', async () => {
    let complete: OrderTrackingCompletion | undefined;
    const setOrderTracking = jest.fn((completion: OrderTrackingCompletion) => {
      complete = completion;
    });
    const sheet = await createPaymentSheet(client(), {
      ...ready,
      applePay: { setOrderTracking },
    });
    const surface = sheetSurfaceId();
    DeviceEventEmitter.emit('onOrderTrackingCallback', {
      confirmSurfaceId: surface,
    });
    expect(setOrderTracking).toHaveBeenCalledTimes(1);
    expect(native.configureOrderTracking).not.toHaveBeenCalled();
    await sheet.destroy();
    complete?.('type', 'order', 'https://example.com', 'token');
    complete?.('type', 'order', 'https://example.com', 'token');
    await settled();
    expect(native.configureOrderTracking).toHaveBeenCalledTimes(1);
    expect(native.configureOrderTracking).toHaveBeenCalledWith('', '', '', '');
    expect(native.configureOrderTracking).not.toHaveBeenCalledWith(
      'type',
      'order',
      'https://example.com',
      'token'
    );

    DeviceEventEmitter.emit('onOrderTrackingCallback', {
      confirmSurfaceId: surface,
    });
    await settled();
    expect(setOrderTracking).toHaveBeenCalledTimes(1);
    expect(native.configureOrderTracking).toHaveBeenCalledTimes(2);
    expect(native.configureOrderTracking).toHaveBeenLastCalledWith(
      '',
      '',
      '',
      ''
    );
  });

  it('releases order tracking for a sheet destroyed before the event', async () => {
    const setOrderTracking = jest.fn();
    const sheet = await createPaymentSheet(client(), {
      ...ready,
      applePay: { setOrderTracking },
    });
    const surface = sheetSurfaceId();
    await sheet.destroy();
    DeviceEventEmitter.emit('onOrderTrackingCallback', {
      confirmSurfaceId: surface,
    });
    await settled();
    expect(setOrderTracking).not.toHaveBeenCalled();
    expect(native.configureOrderTracking).toHaveBeenCalledTimes(1);
    expect(native.configureOrderTracking).toHaveBeenCalledWith('', '', '', '');
  });

  it('releases order tracking once when the merchant callback throws', async () => {
    let complete: OrderTrackingCompletion | undefined;
    const setOrderTracking = jest.fn((completion: OrderTrackingCompletion) => {
      complete = completion;
      throw new Error('order failed');
    });
    await createPaymentSheet(client(), {
      ...ready,
      applePay: { setOrderTracking },
    });
    DeviceEventEmitter.emit('onOrderTrackingCallback', {
      confirmSurfaceId: sheetSurfaceId(),
    });
    complete?.('type', 'order', 'https://example.com', 'token');
    await settled();
    expect(native.configureOrderTracking).toHaveBeenCalledTimes(1);
    expect(native.configureOrderTracking).toHaveBeenCalledWith('', '', '', '');
  });

  it('releases order tracking when the merchant callback rejects', async () => {
    const setOrderTracking = jest.fn(() =>
      Promise.reject(new Error('order failed'))
    );
    await createPaymentSheet(client(), {
      ...ready,
      applePay: { setOrderTracking },
    });
    DeviceEventEmitter.emit('onOrderTrackingCallback', {
      confirmSurfaceId: sheetSurfaceId(),
    });
    await settled();
    await settled();
    expect(native.configureOrderTracking).toHaveBeenCalledTimes(1);
    expect(native.configureOrderTracking).toHaveBeenCalledWith('', '', '', '');
  });

  it('ignores an order-tracking event without a surface id', async () => {
    const setOrderTracking = jest.fn();
    await createPaymentSheet(client(), {
      ...ready,
      applePay: { setOrderTracking },
    });
    DeviceEventEmitter.emit('onOrderTrackingCallback');
    DeviceEventEmitter.emit('onOrderTrackingCallback', {});
    await settled();
    expect(setOrderTracking).not.toHaveBeenCalled();
    expect(native.configureOrderTracking).not.toHaveBeenCalled();
  });

  it('answers order tracking only on the surface named by the event', async () => {
    const sheetTracking = jest.fn((completion: OrderTrackingCompletion) =>
      completion('sheet', 'order', 'https://example.com', 'token')
    );
    const embeddedTracking = jest.fn((completion: OrderTrackingCompletion) =>
      completion('embedded', 'order', 'https://example.com', 'token')
    );
    await createPaymentSheet(client(), {
      ...ready,
      applePay: { setOrderTracking: sheetTracking },
    });
    const sheetSurface = sheetSurfaceId();
    const element = await createEmbeddedPaymentElement(client(), {
      ...embeddedReady,
      applePay: { setOrderTracking: embeddedTracking },
    });
    const embeddedSurface = embeddedSurfaceId();

    DeviceEventEmitter.emit('onOrderTrackingCallback', {
      confirmSurfaceId: sheetSurface,
    });
    expect(sheetTracking).toHaveBeenCalledTimes(1);
    expect(embeddedTracking).not.toHaveBeenCalled();
    expect(native.configureOrderTracking).toHaveBeenLastCalledWith(
      'sheet',
      'order',
      'https://example.com',
      'token'
    );

    DeviceEventEmitter.emit('onOrderTrackingCallback', {
      confirmSurfaceId: embeddedSurface,
    });
    expect(sheetTracking).toHaveBeenCalledTimes(1);
    expect(embeddedTracking).toHaveBeenCalledTimes(1);
    expect(native.configureOrderTracking).toHaveBeenLastCalledWith(
      'embedded',
      'order',
      'https://example.com',
      'token'
    );
    await element.destroy();
  });

  it('releases a retired sheet order-tracking event while an embedded element stays current', async () => {
    const sheetTracking = jest.fn();
    const embeddedTracking = jest.fn();
    const sheet = await createPaymentSheet(client(), {
      ...ready,
      applePay: { setOrderTracking: sheetTracking },
    });
    const sheetSurface = sheetSurfaceId();
    const element = await createEmbeddedPaymentElement(client(), {
      ...embeddedReady,
      applePay: { setOrderTracking: embeddedTracking },
    });
    await sheet.destroy();
    DeviceEventEmitter.emit('onOrderTrackingCallback', {
      confirmSurfaceId: sheetSurface,
    });
    await settled();
    expect(sheetTracking).not.toHaveBeenCalled();
    expect(embeddedTracking).not.toHaveBeenCalled();
    expect(native.configureOrderTracking).toHaveBeenCalledTimes(1);
    expect(native.configureOrderTracking).toHaveBeenCalledWith('', '', '', '');
    await element.destroy();
  });

  it('reports SHEET_INACTIVE when onConfirm rejects after destroy', async () => {
    let rejectConfirm: (reason?: unknown) => void = () => undefined;
    const onConfirm = jest.fn(
      () =>
        new Promise<{ clientSecret: string }>((_resolve, reject) => {
          rejectConfirm = reject;
        })
    );
    const controller = await createFlowController(client(), {
      merchantDisplayName: 'Example Ltd.',
      returnURL: 'myapp://stripe-redirect',
      intent: { mode: paymentMode(), onConfirm },
    });
    emitSheetConfirm({
      paymentMethod: { id: 'pm_reject' },
      shouldSavePaymentMethod: false,
    });
    expect(onConfirm).toHaveBeenCalledTimes(1);
    await controller.destroy();
    rejectConfirm(new Error('server down'));
    await settled();
    expect(native.intentCreationCallback).toHaveBeenCalledTimes(1);
    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      confirmRequestId: 'req-sheet',
      error: SHEET_INACTIVE_ERROR,
    });
  });

  it('does not call native when a confirm event has no confirmRequestId', async () => {
    const onConfirm = jest.fn(async () => ({
      clientSecret: 'pi_missing_secret_value',
    }));
    const sheet = await createFlowController(client(), {
      merchantDisplayName: 'Example Ltd.',
      returnURL: 'myapp://stripe-redirect',
      intent: { mode: paymentMode(), onConfirm },
    });
    const surface = sheetSurfaceId();
    DeviceEventEmitter.emit('onConfirmHandlerCallback', {
      confirmSurfaceId: surface,
      paymentMethod: { id: 'pm_missing' },
      shouldSavePaymentMethod: false,
    });
    expect(onConfirm).not.toHaveBeenCalled();
    expect(native.intentCreationCallback).not.toHaveBeenCalled();
    await sheet.destroy();
    DeviceEventEmitter.emit('onConfirmHandlerCallback', {
      confirmSurfaceId: surface,
      paymentMethod: { id: 'pm_missing_retired' },
      shouldSavePaymentMethod: true,
    });
    await settled();
    expect(onConfirm).not.toHaveBeenCalled();
    expect(native.intentCreationCallback).not.toHaveBeenCalled();

    const confirmationTokenConfirmHandler = jest.fn();
    const tokenSheet = await createPaymentSheet(client(), {
      merchantDisplayName: 'Example Ltd.',
      returnURL: 'myapp://stripe-redirect',
      intent: {
        mode: paymentMode(),
        confirmationTokenConfirmHandler,
      },
    });
    const tokenSurface = sheetSurfaceId();
    DeviceEventEmitter.emit('onConfirmationTokenHandlerCallback', {
      confirmSurfaceId: tokenSurface,
      confirmationToken: { id: 'ct_missing' },
    });
    expect(confirmationTokenConfirmHandler).not.toHaveBeenCalled();
    expect(native.confirmationTokenCreationCallback).not.toHaveBeenCalled();
    await tokenSheet.destroy();
    DeviceEventEmitter.emit('onConfirmationTokenHandlerCallback', {
      confirmSurfaceId: tokenSurface,
      confirmationToken: { id: 'ct_missing_retired' },
    });
    await settled();
    expect(confirmationTokenConfirmHandler).not.toHaveBeenCalled();
    expect(native.confirmationTokenCreationCallback).not.toHaveBeenCalled();
    expect(native.intentCreationCallback).not.toHaveBeenCalled();
  });

  it('keeps retired responders when other listeners already cover every confirm event', async () => {
    const events = [
      'onConfirmHandlerCallback',
      'onConfirmationTokenHandlerCallback',
      'onCustomPaymentMethodConfirmHandlerCallback',
    ] as const;
    const mode = {
      type: 'payment' as const,
      amount: 100,
      currencyCode: 'usd',
      captureMethod: 'Automatic' as const,
    };
    const decoys = events.map((event) =>
      DeviceEventEmitter.addListener(event, () => undefined)
    );
    const warm = await createFlowController(client(), {
      merchantDisplayName: 'Example Ltd.',
      returnURL: 'myapp://stripe-redirect',
      intent: {
        mode,
        onConfirm: async () => ({ clientSecret: 'pi_warm_secret_aaa' }),
      },
    });
    const surface = sheetSurfaceId();
    await warm.destroy();
    decoys.forEach((subscription) => subscription.remove());
    native.intentCreationCallback.mockClear();
    DeviceEventEmitter.emit('onConfirmHandlerCallback', {
      confirmSurfaceId: surface,
      confirmRequestId: 'req-retired-despite-decoys',
      paymentMethod: { id: 'pm_decoy' },
      shouldSavePaymentMethod: false,
    });
    await settled();
    expect(native.intentCreationCallback).toHaveBeenCalledTimes(1);
    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      confirmRequestId: 'req-retired-despite-decoys',
      error: SHEET_INACTIVE_ERROR,
    });

    const baseline = events.map((event) =>
      DeviceEventEmitter.listenerCount(event)
    );
    const addListener = jest.spyOn(DeviceEventEmitter, 'addListener');
    const listenerCount = jest
      .spyOn(DeviceEventEmitter, 'listenerCount')
      .mockReturnValue(0);
    addListener.mockClear();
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
    const added = addListener.mock.calls.map((call) => call[0]);
    listenerCount.mockRestore();
    addListener.mockRestore();
    expect(
      added.filter((event) => event !== 'onConfirmHandlerCallback')
    ).toEqual([]);
    expect(
      added.filter((event) => event === 'onConfirmHandlerCallback')
    ).toHaveLength(4);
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
