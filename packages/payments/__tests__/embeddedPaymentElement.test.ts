import {
  DeviceEventEmitter,
  Platform,
  TurboModuleRegistry,
} from 'react-native';
import {
  FailedError,
  StripeError,
  createStripeClient,
  resolveClientArgs,
  type StripeClient,
} from '@stripe/react-native-core';
import { createEmbeddedPaymentElement } from '../src';
import {
  attachEmbeddedPaymentElementView,
  embeddedEmitter,
  embeddedPaymentElementViewProps,
  subscribeEmbeddedLoadFailure,
} from '../src/embeddedPaymentElement';
import type { CreateEmbeddedPaymentElementOptions } from '../src';

const getEnforcing = TurboModuleRegistry.getEnforcing.bind(TurboModuleRegistry);

const native = {
  createEmbeddedPaymentElement: jest.fn(),
  confirmEmbeddedPaymentElement: jest.fn(),
  updateEmbeddedPaymentElement: jest.fn(),
  clearEmbeddedPaymentOption: jest.fn(),
  intentCreationCallback: jest.fn(async () => undefined),
  confirmationTokenCreationCallback: jest.fn(async () => undefined),
  customPaymentMethodResultCallback: jest.fn(async () => undefined),
  configureOrderTracking: jest.fn(async () => undefined),
  addListener: jest.fn(),
  removeListeners: jest.fn(),
};

const ready: CreateEmbeddedPaymentElementOptions = {
  merchantDisplayName: 'Example Ltd.',
  returnURL: 'myapp://stripe-redirect',
  intent: {
    mode: {
      type: 'payment',
      amount: 1099,
      currencyCode: 'USD',
      captureMethod: 'Automatic',
    },
    onConfirm: async () => ({ clientSecret: 'pi_created_secret_value' }),
  },
};

function client(): StripeClient {
  return createStripeClient({ publishableKey: 'pk_test_embedded' });
}

async function settled(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

const confirmHandlerEvent = 'onConfirmHandlerCallback';
const confirmationTokenEvent = 'onConfirmationTokenHandlerCallback';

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

function emitEmbeddedConfirm(payload: Record<string, unknown>): void {
  DeviceEventEmitter.emit(confirmHandlerEvent, {
    confirmSurfaceId: embeddedSurfaceId(),
    confirmRequestId: 'req-embedded',
    ...payload,
  });
}

function emitEmbeddedConfirmationToken(payload: Record<string, unknown>): void {
  DeviceEventEmitter.emit(confirmationTokenEvent, {
    confirmSurfaceId: embeddedSurfaceId(),
    confirmRequestId: 'req-embedded',
    ...payload,
  });
}

beforeEach(() => {
  Platform.OS = 'ios';
  Object.values(native).forEach((method) => method.mockReset());
  native.createEmbeddedPaymentElement.mockResolvedValue(null);
  native.confirmEmbeddedPaymentElement.mockResolvedValue({
    status: 'completed',
  });
  native.updateEmbeddedPaymentElement.mockResolvedValue({
    status: 'succeeded',
  });
  native.clearEmbeddedPaymentOption.mockResolvedValue(undefined);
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
  // Retired embedded responders stay registered for the process lifetime.
  // Clearing confirm events would drop them while retiredEmbeddedSubs stays set.
  [
    'embeddedPaymentElementFormSheetConfirmComplete',
    'embeddedPaymentElementRowSelectionImmediateAction',
    'embeddedPaymentElementDidUpdatePaymentOption',
    'embeddedPaymentElementLoadingFailed',
    'embeddedPaymentElementUpdateComplete',
  ].forEach((event) => DeviceEventEmitter.removeAllListeners(event));
  jest.restoreAllMocks();
});

describe('createEmbeddedPaymentElement', () => {
  it('installs the client and creates an intent element without a checkout handle', async () => {
    const stripe = client();
    const onPaymentOptionChange = jest.fn();
    const element = await createEmbeddedPaymentElement(stripe, {
      ...ready,
      checkout: { id: 'cs_test' },
      primaryButtonLabel: 'Pay now',
      onPaymentOptionChange,
    } as CreateEmbeddedPaymentElementOptions);
    expect(native.createEmbeddedPaymentElement).toHaveBeenCalledWith(
      {
        mode: {
          type: 'payment',
          amount: 1099,
          currencyCode: 'USD',
          captureMethod: 'Automatic',
        },
        confirmHandler: true,
      },
      expect.objectContaining({
        merchantDisplayName: 'Example Ltd.',
        returnURL: 'myapp://stripe-redirect',
        primaryButtonLabel: 'Pay now',
      }),
      resolveClientArgs(stripe)
    );
    const configuration = native.createEmbeddedPaymentElement.mock.calls[0][1];
    expect(configuration).not.toHaveProperty('checkout');
    expect(configuration).not.toHaveProperty('intent');
    expect(configuration).not.toHaveProperty('onPaymentOptionChange');
    expect(configuration).not.toHaveProperty('client');
    expect(element.status).toBe('ready');
    DeviceEventEmitter.emit('embeddedPaymentElementDidUpdatePaymentOption', {
      paymentOption: {
        label: 'Card',
        image: 'img',
        paymentMethodType: 'card',
        mandateHTML: '<b>mandate</b>',
      },
    });
    expect(element.paymentOption).toEqual({
      label: 'Card',
      image: 'img',
      paymentMethodType: 'card',
      mandateHTML: '<b>mandate</b>',
    });
    expect(onPaymentOptionChange).toHaveBeenCalledWith({
      label: 'Card',
      image: 'img',
      paymentMethodType: 'card',
      mandateHTML: '<b>mandate</b>',
    });
    DeviceEventEmitter.emit('embeddedPaymentElementDidUpdatePaymentOption', {
      paymentOption: null,
    });
    expect(element.paymentOption).toBeUndefined();
    expect(onPaymentOptionChange).toHaveBeenCalledWith(null);
  });

  it('tags the view intent configuration with the element surface', async () => {
    const element = await createEmbeddedPaymentElement(client(), ready);
    const props = embeddedPaymentElementViewProps(element);
    expect(props?.intentConfiguration).toEqual({
      mode: {
        type: 'payment',
        amount: 1099,
        currencyCode: 'USD',
        captureMethod: 'Automatic',
      },
      confirmHandler: true,
      confirmSurfaceId: embeddedSurfaceId(),
    });
    expect(props?.configuration.confirmSurfaceId).toBe(embeddedSurfaceId());
    await element.destroy();
  });

  it('rejects an empty merchant display name, a missing intent, and both confirm handlers', async () => {
    await expect(
      createEmbeddedPaymentElement(client(), {
        ...ready,
        merchantDisplayName: '',
      })
    ).rejects.toMatchObject({
      code: 'Failed',
      message: 'merchantDisplayName cannot be empty or null.',
    });
    await expect(
      createEmbeddedPaymentElement(client(), {
        ...ready,
        merchantDisplayName: undefined as unknown as string,
      })
    ).rejects.toBeInstanceOf(FailedError);
    await expect(
      createEmbeddedPaymentElement(client(), {
        ...ready,
        intent:
          undefined as unknown as CreateEmbeddedPaymentElementOptions['intent'],
      })
    ).rejects.toMatchObject({
      code: 'Failed',
      message: 'Embedded Payment Element requires an intent configuration.',
    });
    await expect(
      createEmbeddedPaymentElement(client(), {
        ...ready,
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
    expect(native.createEmbeddedPaymentElement).not.toHaveBeenCalled();
  });

  it('ignores a confirm event owned by a payment sheet', async () => {
    const onConfirm = jest.fn(async () => ({
      clientSecret: 'pi_embedded_secret_value',
    }));
    await createEmbeddedPaymentElement(client(), {
      ...ready,
      intent: {
        ...ready.intent,
        onConfirm,
      },
    });
    DeviceEventEmitter.emit('onConfirmHandlerCallback', {
      confirmSurfaceId: 'payment-sheet-1',
      confirmRequestId: 'req-sheet',
      paymentMethod: { id: 'pm_sheet' },
      shouldSavePaymentMethod: false,
    });
    await settled();
    expect(onConfirm).not.toHaveBeenCalled();
    expect(native.intentCreationCallback).not.toHaveBeenCalled();
  });

  it('throws a load failure and does not keep confirm handlers', async () => {
    const onConfirm = jest.fn(async () => ({
      clientSecret: 'pi_should_not_secret',
    }));
    native.createEmbeddedPaymentElement.mockImplementation(
      async (_intent, configuration: { confirmSurfaceId: string }) => {
        DeviceEventEmitter.emit('embeddedPaymentElementLoadingFailed', {
          message: 'bad appearance',
          confirmSurfaceId: configuration.confirmSurfaceId,
          failureKind: 'configure',
        });
        return null;
      }
    );
    await expect(
      createEmbeddedPaymentElement(client(), {
        ...ready,
        intent: {
          mode: {
            type: 'payment',
            amount: 100,
            currencyCode: 'usd',
            captureMethod: 'Automatic',
          },
          onConfirm,
        },
      })
    ).rejects.toMatchObject({ code: 'Failed', message: 'bad appearance' });
    const failedSurface = (
      native.createEmbeddedPaymentElement.mock.calls[0]?.[1] as {
        confirmSurfaceId?: string;
      }
    ).confirmSurfaceId;
    expect(typeof failedSurface).toBe('string');
    native.createEmbeddedPaymentElement.mockImplementation(
      async (_intent, configuration: { confirmSurfaceId: string }) => {
        DeviceEventEmitter.emit('embeddedPaymentElementLoadingFailed', {
          confirmSurfaceId: configuration.confirmSurfaceId,
          failureKind: 'configure',
        });
        return null;
      }
    );
    const secondConfirm = jest.fn();
    await expect(
      createEmbeddedPaymentElement(client(), {
        ...ready,
        intent: { ...ready.intent, onConfirm: secondConfirm },
      })
    ).rejects.toMatchObject({ message: 'The operation failed' });
    DeviceEventEmitter.emit(confirmHandlerEvent, {
      confirmSurfaceId: failedSurface,
      confirmRequestId: 'req-failed',
      paymentMethod: { id: 'pm_failed' },
      shouldSavePaymentMethod: false,
    });
    emitEmbeddedConfirm({
      paymentMethod: { id: 'pm_123' },
      shouldSavePaymentMethod: true,
    });
    await settled();
    expect(onConfirm).not.toHaveBeenCalled();
    expect(secondConfirm).not.toHaveBeenCalled();
    expect(native.intentCreationCallback).not.toHaveBeenCalled();
    native.createEmbeddedPaymentElement.mockImplementation(async () => {
      DeviceEventEmitter.emit('embeddedPaymentElementLoadingFailed', {
        message: 'unaddressed',
        failureKind: 'configure',
      });
      return null;
    });
    const unaddressed = await createEmbeddedPaymentElement(client(), ready);
    expect(unaddressed.status).toBe('ready');
  });

  it('rejects only the in-flight create whose surface failed', async () => {
    const pending: Array<() => void> = [];
    native.createEmbeddedPaymentElement.mockImplementation(
      () =>
        new Promise((resolve) => {
          pending.push(() => resolve(null));
        })
    );
    const first = createEmbeddedPaymentElement(client(), ready);
    const second = createEmbeddedPaymentElement(client(), ready);
    const [firstSurface, secondSurface] =
      native.createEmbeddedPaymentElement.mock.calls.map(
        (call) => (call[1] as { confirmSurfaceId: string }).confirmSurfaceId
      );
    expect(firstSurface).not.toBe(secondSurface);
    DeviceEventEmitter.emit('embeddedPaymentElementLoadingFailed', {
      message: 'second failed',
      confirmSurfaceId: secondSurface,
      failureKind: 'configure',
    });
    const outcomes = Promise.allSettled([first, second]);
    pending.forEach((release) => release());
    const [firstOutcome, secondOutcome] = await outcomes;
    // iOS lets only the newest create adopt, so the older one is inactive
    // rather than carrying the newer create's failure.
    expect(firstOutcome).toMatchObject({
      status: 'rejected',
      reason: {
        message: 'This Embedded Payment Element is no longer active.',
      },
    });
    expect(secondOutcome).toMatchObject({
      status: 'rejected',
      reason: { code: 'Failed', message: 'second failed' },
    });
  });

  it('throws when native create resolves an error or rejects', async () => {
    native.createEmbeddedPaymentElement.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'bad config' },
    });
    await expect(
      createEmbeddedPaymentElement(client(), ready)
    ).rejects.toMatchObject({ code: 'Failed', message: 'bad config' });
    native.createEmbeddedPaymentElement.mockRejectedValueOnce(
      new Error('bridge down')
    );
    await expect(
      createEmbeddedPaymentElement(client(), ready)
    ).rejects.toMatchObject({ code: 'Failed', message: 'bridge down' });
  });

  it('warns on iOS when returnURL is missing and reuses the emitter', async () => {
    const warn = jest
      .spyOn(console, 'warn')
      .mockImplementation(() => undefined);
    Platform.OS = 'ios';
    await createEmbeddedPaymentElement(client(), {
      merchantDisplayName: 'Example Ltd.',
      intent: ready.intent,
    });
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("'createEmbeddedPaymentElement'")
    );
    warn.mockClear();
    await createEmbeddedPaymentElement(client(), ready);
    expect(warn).not.toHaveBeenCalled();
    Platform.OS = 'android';
    await createEmbeddedPaymentElement(client(), {
      merchantDisplayName: 'Example Ltd.',
      intent: ready.intent,
    });
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('maps confirm results', async () => {
    const element = await createEmbeddedPaymentElement(client(), ready);
    await expect(element.confirm()).resolves.toEqual({ status: 'completed' });
    expect(element.status).toBe('ready');
    native.confirmEmbeddedPaymentElement.mockResolvedValueOnce({
      status: 'canceled',
    });
    await expect(element.confirm()).resolves.toEqual({ status: 'canceled' });
    native.confirmEmbeddedPaymentElement.mockResolvedValueOnce({
      status: 'failed',
      error: 'card declined',
    });
    await expect(element.confirm()).resolves.toEqual({
      status: 'failed',
      error: expect.objectContaining({
        code: 'Failed',
        message: 'card declined',
      }),
    });
    native.confirmEmbeddedPaymentElement.mockResolvedValueOnce({
      status: 'failed',
      error: { code: 'Failed', message: 'issuer' },
    });
    await expect(element.confirm()).resolves.toEqual({
      status: 'failed',
      error: expect.objectContaining({ message: 'issuer' }),
    });
    native.confirmEmbeddedPaymentElement.mockResolvedValueOnce({
      status: 'failed',
    });
    await expect(element.confirm()).resolves.toEqual({
      status: 'failed',
      error: expect.objectContaining({ code: 'Failed' }),
    });
    native.confirmEmbeddedPaymentElement.mockResolvedValueOnce({
      status: 'unknown',
    });
    await expect(element.confirm()).resolves.toEqual({
      status: 'failed',
      error: expect.objectContaining({ message: 'The operation failed' }),
    });
    native.confirmEmbeddedPaymentElement.mockResolvedValueOnce(null);
    await expect(element.confirm()).resolves.toEqual({
      status: 'failed',
      error: expect.objectContaining({ message: 'The operation failed' }),
    });
    native.confirmEmbeddedPaymentElement.mockRejectedValueOnce(
      new Error('confirm down')
    );
    await expect(element.confirm()).rejects.toMatchObject({
      message: 'confirm down',
    });
    expect(element.status).toBe('ready');
  });

  it('delivers onConfirm results and handler callbacks', async () => {
    const onConfirm = jest
      .fn()
      .mockResolvedValueOnce({ clientSecret: 'pi_ok_secret_value' })
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('server down'))
      .mockRejectedValueOnce('nope');
    const element = await createEmbeddedPaymentElement(client(), {
      ...ready,
      intent: {
        mode: {
          type: 'payment',
          amount: 100,
          currencyCode: 'usd',
          captureMethod: 'Automatic',
        },
        paymentMethodTypes: ['card'],
        onConfirm,
      },
    });
    emitEmbeddedConfirm({
      paymentMethod: { id: 'pm_123' },
      shouldSavePaymentMethod: true,
    });
    await settled();
    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      confirmRequestId: 'req-embedded',
      clientSecret: 'pi_ok_secret_value',
    });
    emitEmbeddedConfirm({
      paymentMethod: { id: 'pm_123' },
      shouldSavePaymentMethod: false,
    });
    await settled();
    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      confirmRequestId: 'req-embedded',
      error: {
        code: 'Failed',
        message: 'Missing client secret',
        localizedMessage: 'Missing client secret',
      },
    });
    emitEmbeddedConfirm({
      paymentMethod: { id: 'pm_123' },
      shouldSavePaymentMethod: false,
    });
    await settled();
    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      confirmRequestId: 'req-embedded',
      error: {
        code: 'Failed',
        message: 'server down',
        localizedMessage: 'server down',
      },
    });
    emitEmbeddedConfirm({
      paymentMethod: { id: 'pm_123' },
    });
    await settled();
    expect(native.intentCreationCallback).toHaveBeenLastCalledWith({
      confirmRequestId: 'req-embedded',
      error: {
        code: 'Failed',
        message: 'The operation failed',
        localizedMessage: 'The operation failed',
      },
    });
    expect(onConfirm).toHaveBeenCalledWith({
      type: 'paymentMethod',
      paymentMethod: { id: 'pm_123' },
      shouldSavePaymentMethod: false,
    });

    const confirmHandler = jest.fn((_paymentMethod, _shouldSave, callback) => {
      callback({ clientSecret: 'pi_from_handler_secret_value' });
    });
    await createEmbeddedPaymentElement(client(), {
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
    expect(native.createEmbeddedPaymentElement).toHaveBeenLastCalledWith(
      {
        mode: {
          type: 'payment',
          amount: 100,
          currencyCode: 'usd',
          captureMethod: 'Automatic',
        },
        confirmHandler: true,
      },
      expect.any(Object),
      expect.any(Object)
    );
    emitEmbeddedConfirm({
      paymentMethod: { id: 'pm_456' },
      shouldSavePaymentMethod: 0,
    });
    await settled();
    expect(confirmHandler).toHaveBeenCalledWith(
      { id: 'pm_456' },
      false,
      expect.any(Function)
    );
    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      confirmRequestId: 'req-embedded',
      clientSecret: 'pi_from_handler_secret_value',
    });

    const confirmationTokenConfirmHandler = jest.fn((_token, callback) => {
      callback({
        error: {
          code: 'Failed' as const,
          message: 'token failed',
          localizedMessage: 'token failed',
        },
      });
    });
    await createEmbeddedPaymentElement(client(), {
      merchantDisplayName: 'Example Ltd.',
      returnURL: 'myapp://stripe-redirect',
      intent: {
        mode: {
          type: 'setup',
          currencyCode: 'usd',
          setupFutureUsage: 'OffSession',
        },
        confirmationTokenConfirmHandler,
      },
    });
    expect(native.createEmbeddedPaymentElement).toHaveBeenLastCalledWith(
      {
        mode: {
          type: 'setup',
          currencyCode: 'usd',
          setupFutureUsage: 'OffSession',
        },
        confirmationTokenConfirmHandler: true,
      },
      expect.any(Object),
      expect.any(Object)
    );
    emitEmbeddedConfirmationToken({
      confirmationToken: { id: 'ct_123' },
    });
    await settled();
    expect(native.confirmationTokenCreationCallback).toHaveBeenCalledWith({
      confirmRequestId: 'req-embedded',
      error: {
        code: 'Failed',
        message: 'token failed',
        localizedMessage: 'token failed',
      },
    });

    await createEmbeddedPaymentElement(client(), {
      merchantDisplayName: 'Example Ltd.',
      returnURL: 'myapp://stripe-redirect',
      intent: {
        mode: {
          type: 'payment',
          amount: 50,
          currencyCode: 'usd',
          captureMethod: 'Automatic',
        },
        onBehalfOf: 'acct_1',
      },
    });
    expect(native.createEmbeddedPaymentElement).toHaveBeenLastCalledWith(
      {
        mode: {
          type: 'payment',
          amount: 50,
          currencyCode: 'usd',
          captureMethod: 'Automatic',
        },
        onBehalfOf: 'acct_1',
      },
      expect.any(Object),
      expect.any(Object)
    );
    const callsBeforeDestroy = onConfirm.mock.calls.length;
    await element.destroy();
    native.intentCreationCallback.mockClear();
    emitEmbeddedConfirm({
      paymentMethod: { id: 'pm_123' },
      shouldSavePaymentMethod: true,
    });
    await settled();
    expect(onConfirm).toHaveBeenCalledTimes(callsBeforeDestroy);
  });

  it('wires form sheet, row selection, custom payment methods, and order tracking', async () => {
    const onFormSheetConfirmComplete = jest.fn();
    const onSelectPaymentOption = jest.fn();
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
    await createEmbeddedPaymentElement(client(), {
      ...ready,
      formSheetAction: { type: 'confirm', onFormSheetConfirmComplete },
      rowSelectionBehavior: { type: 'immediateAction', onSelectPaymentOption },
      embeddedViewDisplaysMandateText: false,
      applePay: { merchantCountryCode: 'US', setOrderTracking },
      customPaymentMethodConfiguration: {
        customPaymentMethods: [{ id: 'cpmt_1' }],
        confirmCustomPaymentMethodCallback,
      },
    });
    expect(native.createEmbeddedPaymentElement).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({
        embeddedViewDisplaysMandateText: false,
        formSheetAction: { type: 'confirm' },
        rowSelectionBehavior: { type: 'immediateAction' },
        applePay: { merchantCountryCode: 'US', setOrderTracking: true },
        customPaymentMethodConfiguration: {
          customPaymentMethods: [{ id: 'cpmt_1' }],
        },
      }),
      expect.any(Object)
    );
    DeviceEventEmitter.emit('embeddedPaymentElementFormSheetConfirmComplete', {
      status: 'completed',
      confirmSurfaceId: embeddedSurfaceId(),
    });
    DeviceEventEmitter.emit(
      'embeddedPaymentElementRowSelectionImmediateAction'
    );
    const surface = embeddedSurfaceId();
    DeviceEventEmitter.emit('onCustomPaymentMethodConfirmHandlerCallback', {
      confirmSurfaceId: surface,
      customPaymentMethod: { id: 'cpmt_1' },
      billingDetails: { name: 'Ada' },
    });
    DeviceEventEmitter.emit('onOrderTrackingCallback', {
      confirmSurfaceId: surface,
    });
    await settled();
    expect(onFormSheetConfirmComplete).toHaveBeenCalledWith({
      status: 'completed',
    });
    expect(onSelectPaymentOption).toHaveBeenCalledTimes(1);
    expect(confirmCustomPaymentMethodCallback).toHaveBeenCalledWith(
      { id: 'cpmt_1' },
      { name: 'Ada' },
      expect.any(Function)
    );
    expect(setOrderTracking).toHaveBeenCalledWith(expect.any(Function));
    expect(native.customPaymentMethodResultCallback).toHaveBeenCalledWith({
      status: 'completed',
      confirmSurfaceId: surface,
    });
    expect(native.configureOrderTracking).toHaveBeenCalledWith(
      'type',
      'order',
      'https://example.com',
      'token'
    );

    const bareCustom = jest.fn();
    await createEmbeddedPaymentElement(client(), {
      ...ready,
      formSheetAction: { type: 'confirm' },
      rowSelectionBehavior: { type: 'immediateAction' },
      customPaymentMethodConfiguration: {
        confirmCustomPaymentMethodCallback: bareCustom,
      },
    });
    const bareSurface = embeddedSurfaceId();
    DeviceEventEmitter.emit('onCustomPaymentMethodConfirmHandlerCallback', {});
    DeviceEventEmitter.emit('onCustomPaymentMethodConfirmHandlerCallback', {
      confirmSurfaceId: bareSurface,
    });
    await settled();
    expect(bareCustom).toHaveBeenCalledTimes(1);
    expect(bareCustom).toHaveBeenCalledWith({}, null, expect.any(Function));

    await createEmbeddedPaymentElement(client(), {
      ...ready,
      formSheetAction: { type: 'continue' },
      rowSelectionBehavior: { type: 'default' },
      applePay: { merchantCountryCode: 'US' },
      customPaymentMethodConfiguration: { customPaymentMethods: [] },
    });
    expect(native.createEmbeddedPaymentElement).toHaveBeenLastCalledWith(
      expect.any(Object),
      expect.objectContaining({
        formSheetAction: { type: 'continue' },
        rowSelectionBehavior: { type: 'default' },
        applePay: { merchantCountryCode: 'US' },
      }),
      expect.any(Object)
    );
  });

  it('ignores an order-tracking event without a surface id or for an unknown surface', async () => {
    Platform.OS = 'android';
    const setOrderTracking = jest.fn();
    const element = await createEmbeddedPaymentElement(client(), {
      ...ready,
      applePay: { setOrderTracking },
    });
    const retired = await createEmbeddedPaymentElement(client(), ready);
    await retired.destroy();
    expect(element.status).toBe('ready');
    DeviceEventEmitter.emit('onOrderTrackingCallback');
    DeviceEventEmitter.emit('onOrderTrackingCallback', {});
    DeviceEventEmitter.emit('onOrderTrackingCallback', {
      confirmSurfaceId: 'embedded-unknown',
    });
    await settled();
    expect(setOrderTracking).not.toHaveBeenCalled();
    expect(native.configureOrderTracking).not.toHaveBeenCalled();
    await element.destroy();
  });

  it('releases order tracking with empty values for a destroyed element', async () => {
    const setOrderTracking = jest.fn();
    const element = await createEmbeddedPaymentElement(client(), {
      ...ready,
      applePay: { setOrderTracking },
    });
    const surface = embeddedSurfaceId();
    await element.destroy();
    DeviceEventEmitter.emit('onOrderTrackingCallback', {
      confirmSurfaceId: surface,
    });
    await settled();
    expect(setOrderTracking).not.toHaveBeenCalled();
    expect(native.configureOrderTracking).toHaveBeenCalledTimes(1);
    expect(native.configureOrderTracking).toHaveBeenCalledWith('', '', '', '');
  });

  it('releases order tracking when the element is destroyed before the completion', async () => {
    let complete:
      | ((
          orderTypeIdentifier: string,
          orderIdentifier: string,
          webServiceUrl: string,
          authenticationToken: string
        ) => void)
      | undefined;
    const setOrderTracking = jest.fn(
      (completion: NonNullable<typeof complete>) => {
        complete = completion;
      }
    );
    const element = await createEmbeddedPaymentElement(client(), {
      ...ready,
      applePay: { setOrderTracking },
    });
    DeviceEventEmitter.emit('onOrderTrackingCallback', {
      confirmSurfaceId: embeddedSurfaceId(),
    });
    await element.destroy();
    complete?.('type', 'order', 'https://example.com', 'token');
    await settled();
    expect(setOrderTracking).toHaveBeenCalledTimes(1);
    expect(native.configureOrderTracking).toHaveBeenCalledTimes(1);
    expect(native.configureOrderTracking).toHaveBeenCalledWith('', '', '', '');
  });

  it('releases order tracking once when the merchant callback throws', async () => {
    let complete:
      | ((
          orderTypeIdentifier: string,
          orderIdentifier: string,
          webServiceUrl: string,
          authenticationToken: string
        ) => void)
      | undefined;
    const setOrderTracking = jest.fn(
      (completion: NonNullable<typeof complete>) => {
        complete = completion;
        throw new Error('order failed');
      }
    );
    const element = await createEmbeddedPaymentElement(client(), {
      ...ready,
      applePay: { setOrderTracking },
    });
    DeviceEventEmitter.emit('onOrderTrackingCallback', {
      confirmSurfaceId: embeddedSurfaceId(),
    });
    complete?.('type', 'order', 'https://example.com', 'token');
    await settled();
    expect(native.configureOrderTracking).toHaveBeenCalledTimes(1);
    expect(native.configureOrderTracking).toHaveBeenCalledWith('', '', '', '');
    await element.destroy();
  });

  it('releases order tracking when the merchant callback rejects', async () => {
    const setOrderTracking = jest.fn(() =>
      Promise.reject(new Error('order failed'))
    );
    const element = await createEmbeddedPaymentElement(client(), {
      ...ready,
      applePay: { setOrderTracking },
    });
    DeviceEventEmitter.emit('onOrderTrackingCallback', {
      confirmSurfaceId: embeddedSurfaceId(),
    });
    await settled();
    await settled();
    expect(native.configureOrderTracking).toHaveBeenCalledTimes(1);
    expect(native.configureOrderTracking).toHaveBeenCalledWith('', '', '', '');
    await element.destroy();
  });

  it('resolves update results and keeps the previous handler when update fails', async () => {
    const first = jest.fn(async () => ({
      clientSecret: 'pi_first_secret_aaa',
    }));
    const element = await createEmbeddedPaymentElement(client(), {
      ...ready,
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
    const createdIntent =
      embeddedPaymentElementViewProps(element)?.intentConfiguration;
    await expect(element.update()).resolves.toBe('succeeded');
    expect(embeddedPaymentElementViewProps(element)?.intentConfiguration).toBe(
      createdIntent
    );
    DeviceEventEmitter.emit('embeddedPaymentElementDidUpdatePaymentOption', {
      paymentOption: { label: 'Card', image: 'img' },
    });
    expect(element.paymentOption).toEqual({ label: 'Card', image: 'img' });
    await expect(
      element.update({
        mode: {
          type: 'payment',
          amount: 250,
          currencyCode: 'usd',
          captureMethod: 'Automatic',
        },
      })
    ).resolves.toBe('succeeded');
    expect(native.updateEmbeddedPaymentElement).toHaveBeenLastCalledWith({
      mode: {
        type: 'payment',
        amount: 250,
        currencyCode: 'usd',
        captureMethod: 'Automatic',
      },
      confirmHandler: true,
      confirmSurfaceId:
        embeddedPaymentElementViewProps(element)?.configuration
          .confirmSurfaceId,
    });
    expect(embeddedPaymentElementViewProps(element)?.intentConfiguration).toBe(
      createdIntent
    );
    native.updateEmbeddedPaymentElement.mockResolvedValueOnce({
      status: 'canceled',
    });
    await expect(
      element.update({
        mode: {
          type: 'payment',
          amount: 10,
          currencyCode: 'usd',
          captureMethod: 'Automatic',
        },
      })
    ).resolves.toBe('canceled');
    native.updateEmbeddedPaymentElement.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'amount changed' },
    });
    await expect(
      element.update({
        mode: {
          type: 'payment',
          amount: 1,
          currencyCode: 'usd',
          captureMethod: 'Automatic',
        },
      })
    ).resolves.toBe('failed');
    expect(embeddedPaymentElementViewProps(element)?.intentConfiguration).toBe(
      createdIntent
    );
    native.updateEmbeddedPaymentElement.mockResolvedValueOnce(null);
    await expect(
      element.update({
        mode: {
          type: 'payment',
          amount: 2,
          currencyCode: 'usd',
          captureMethod: 'Automatic',
        },
      })
    ).resolves.toBe('failed');
    native.updateEmbeddedPaymentElement.mockRejectedValueOnce(
      new Error('update down')
    );
    await expect(
      element.update({
        mode: {
          type: 'payment',
          amount: 3,
          currencyCode: 'usd',
          captureMethod: 'Automatic',
        },
      })
    ).resolves.toBe('failed');
    emitEmbeddedConfirm({
      paymentMethod: { id: 'pm_123' },
      shouldSavePaymentMethod: true,
    });
    await settled();
    expect(first).toHaveBeenCalledTimes(1);
    await expect(
      element.update({
        confirmHandler: jest.fn(),
        confirmationTokenConfirmHandler: jest.fn(),
      })
    ).rejects.toMatchObject({
      message:
        'You must provide either `confirmHandler` or `confirmationTokenConfirmHandler`, but not both',
    });
  });

  it('resolves canceled when a newer update supersedes an in-flight update', async () => {
    const element = await createEmbeddedPaymentElement(client(), ready);
    let releaseBlocked: () => void = () => undefined;
    let blockNext = true;
    native.updateEmbeddedPaymentElement.mockImplementation(async () => {
      if (blockNext) {
        blockNext = false;
        await new Promise<void>((resolve) => {
          releaseBlocked = resolve;
        });
      }
      return { status: 'succeeded' };
    });
    const first = element.update({
      mode: {
        type: 'payment',
        amount: 200,
        currencyCode: 'USD',
        captureMethod: 'Automatic',
      },
    });
    await Promise.resolve();
    const second = element.update({
      mode: {
        type: 'payment',
        amount: 300,
        currencyCode: 'USD',
        captureMethod: 'Automatic',
      },
    });
    await expect(second).resolves.toBe('succeeded');
    releaseBlocked();
    await expect(first).resolves.toBe('canceled');
  });

  it('resolves canceled when a superseded update fails', async () => {
    const element = await createEmbeddedPaymentElement(client(), ready);
    let releaseBlocked: () => void = () => undefined;
    let blockNext = true;
    native.updateEmbeddedPaymentElement.mockImplementation(async () => {
      if (blockNext) {
        blockNext = false;
        await new Promise<void>((resolve) => {
          releaseBlocked = resolve;
        });
        throw new Error('stale update failed');
      }
      return { status: 'succeeded' };
    });
    const first = element.update({
      mode: {
        type: 'payment',
        amount: 200,
        currencyCode: 'USD',
        captureMethod: 'Automatic',
      },
    });
    await Promise.resolve();
    const second = element.update({
      mode: {
        type: 'payment',
        amount: 300,
        currencyCode: 'USD',
        captureMethod: 'Automatic',
      },
    });
    await expect(second).resolves.toBe('succeeded');
    releaseBlocked();
    await expect(first).resolves.toBe('canceled');
  });

  it('throws client_mismatch when a superseded update resolves a mismatch', async () => {
    const element = await createEmbeddedPaymentElement(client(), ready);
    let releaseBlocked: (value: unknown) => void = () => undefined;
    let blockNext = true;
    native.updateEmbeddedPaymentElement.mockImplementation(async () => {
      if (blockNext) {
        blockNext = false;
        return new Promise((resolve) => {
          releaseBlocked = resolve;
        });
      }
      return { status: 'succeeded' };
    });
    const first = element.update({
      mode: {
        type: 'payment',
        amount: 200,
        currencyCode: 'USD',
        captureMethod: 'Automatic',
      },
    });
    await Promise.resolve();
    const second = element.update({
      mode: {
        type: 'payment',
        amount: 300,
        currencyCode: 'USD',
        captureMethod: 'Automatic',
      },
    });
    await expect(second).resolves.toBe('succeeded');
    releaseBlocked({
      error: {
        code: 'Failed',
        stripeErrorCode: 'client_mismatch',
        message: 'Embedded update used a different client.',
      },
    });
    await expect(first).rejects.toMatchObject({
      code: 'Failed',
      stripeErrorCode: 'client_mismatch',
      message: 'Embedded update used a different client.',
    });
    expect(element.status).toBe('ready');
  });

  it('clears the selection and rejects use after destroy', async () => {
    const onPaymentOptionChange = jest.fn();
    const element = await createEmbeddedPaymentElement(client(), {
      ...ready,
      onPaymentOptionChange,
    });
    let release: (value: unknown) => void = () => undefined;
    native.confirmEmbeddedPaymentElement.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = resolve;
        })
    );
    const pending = element.confirm();
    expect(element.status).toBe('confirming');
    await element.destroy();
    release({ status: 'completed' });
    await expect(pending).resolves.toEqual({ status: 'completed' });
    expect(element.status).toBe('destroyed');
    await element.destroy();
    await expect(element.confirm()).rejects.toMatchObject({
      message: 'This Embedded Payment Element has been destroyed.',
    });
    await expect(
      element.update({
        mode: {
          type: 'payment',
          amount: 1,
          currencyCode: 'USD',
          captureMethod: 'Automatic',
        },
      })
    ).rejects.toMatchObject({
      message: 'This Embedded Payment Element has been destroyed.',
    });
    await expect(element.clear()).rejects.toMatchObject({
      message: 'This Embedded Payment Element has been destroyed.',
    });

    const live = await createEmbeddedPaymentElement(client(), {
      ...ready,
      onPaymentOptionChange,
    });
    DeviceEventEmitter.emit('embeddedPaymentElementDidUpdatePaymentOption', {
      paymentOption: { label: 'Card', image: 'img' },
    });
    await live.clear();
    expect(native.clearEmbeddedPaymentOption).toHaveBeenCalledWith(
      -1,
      embeddedSurfaceId()
    );
    expect(live.paymentOption).toBeUndefined();
    expect(onPaymentOptionChange).toHaveBeenCalledWith(null);
  });

  it('ignores a load failure raised while an update is in flight', async () => {
    const element = await createEmbeddedPaymentElement(client(), ready);
    const surface = embeddedSurfaceId();
    const handler = jest.fn();
    const stop = subscribeEmbeddedLoadFailure(surface, handler);
    native.updateEmbeddedPaymentElement.mockImplementation(async () => {
      DeviceEventEmitter.emit('embeddedPaymentElementLoadingFailed', {
        message: 'during update',
        confirmSurfaceId: surface,
        failureKind: 'update',
      });
      return null;
    });
    await expect(
      element.update({
        mode: {
          type: 'payment',
          amount: 4,
          currencyCode: 'USD',
          captureMethod: 'Automatic',
        },
      })
    ).resolves.toBe('failed');
    expect(handler).not.toHaveBeenCalled();
    DeviceEventEmitter.emit('embeddedPaymentElementLoadingFailed', {
      message: 'other surface',
      confirmSurfaceId: 'embedded-other',
      failureKind: 'configure',
    });
    expect(handler).not.toHaveBeenCalled();
    DeviceEventEmitter.emit('embeddedPaymentElementLoadingFailed', {
      message: 'after update',
      confirmSurfaceId: surface,
      failureKind: 'configure',
    });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler.mock.calls[0][0]).toMatchObject({ message: 'after update' });
    stop();
    await element.destroy();
  });

  it('scopes an Android configure failure to the element that failed', async () => {
    Platform.OS = 'android';
    const elementA = await createEmbeddedPaymentElement(client(), ready);
    const surfaceA = embeddedSurfaceId();
    const elementB = await createEmbeddedPaymentElement(client(), ready);
    const surfaceB = embeddedSurfaceId();
    const handlerA = jest.fn();
    const handlerB = jest.fn();
    const stopA = subscribeEmbeddedLoadFailure(surfaceA, handlerA);
    const stopB = subscribeEmbeddedLoadFailure(surfaceB, handlerB);
    DeviceEventEmitter.emit('embeddedPaymentElementLoadingFailed', {
      message: 'A failed',
      confirmSurfaceId: surfaceA,
      failureKind: 'configure',
    });
    expect(handlerA).toHaveBeenCalledTimes(1);
    expect(handlerA.mock.calls[0][0]).toMatchObject({ message: 'A failed' });
    expect(handlerB).not.toHaveBeenCalled();
    expect(elementA.status).toBe('ready');
    expect(elementB.status).toBe('ready');
    stopA();
    stopB();
  });

  it('settles an in-flight Android update when another element fails to configure', async () => {
    Platform.OS = 'android';
    const elementA = await createEmbeddedPaymentElement(client(), ready);
    const surfaceA = embeddedSurfaceId();
    const elementB = await createEmbeddedPaymentElement(client(), ready);
    const surfaceB = embeddedSurfaceId();
    const viewA = { confirm: jest.fn(), update: jest.fn(), clear: jest.fn() };
    const viewB = { confirm: jest.fn(), update: jest.fn(), clear: jest.fn() };
    attachEmbeddedPaymentElementView(elementA, viewA);
    attachEmbeddedPaymentElementView(elementB, viewB);
    const handlerA = jest.fn();
    const handlerB = jest.fn();
    const stopA = subscribeEmbeddedLoadFailure(surfaceA, handlerA);
    const stopB = subscribeEmbeddedLoadFailure(surfaceB, handlerB);
    const updating = elementA.update({
      mode: {
        type: 'payment',
        amount: 7,
        currencyCode: 'USD',
        captureMethod: 'Automatic',
      },
    });
    DeviceEventEmitter.emit('embeddedPaymentElementLoadingFailed', {
      message: 'B failed',
      confirmSurfaceId: surfaceB,
      failureKind: 'configure',
    });
    expect(handlerB).toHaveBeenCalledTimes(1);
    expect(handlerB.mock.calls[0][0]).toMatchObject({ message: 'B failed' });
    expect(handlerA).not.toHaveBeenCalled();
    DeviceEventEmitter.emit('embeddedPaymentElementUpdateComplete', {
      status: 'succeeded',
      confirmSurfaceId: surfaceA,
      updateRequestId: JSON.parse(viewA.update.mock.calls[0][0])
        .updateRequestId,
    });
    await expect(updating).resolves.toBe('succeeded');
    expect(elementA.status).toBe('ready');
    stopA();
    stopB();
  });

  it('keeps a ready iOS element when a second create fails', async () => {
    const elementA = await createEmbeddedPaymentElement(client(), ready);
    const surfaceA = embeddedSurfaceId();
    const handlerA = jest.fn();
    const stopA = subscribeEmbeddedLoadFailure(surfaceA, handlerA);
    native.createEmbeddedPaymentElement.mockImplementation(
      async (_intent, configuration: { confirmSurfaceId: string }) => {
        DeviceEventEmitter.emit('embeddedPaymentElementLoadingFailed', {
          message: 'B failed',
          confirmSurfaceId: configuration.confirmSurfaceId,
          failureKind: 'configure',
        });
        return null;
      }
    );
    await expect(
      createEmbeddedPaymentElement(client(), ready)
    ).rejects.toMatchObject({ code: 'Failed', message: 'B failed' });
    expect(handlerA).not.toHaveBeenCalled();
    expect(elementA.status).toBe('ready');
    native.createEmbeddedPaymentElement.mockResolvedValue(null);
    await createEmbeddedPaymentElement(client(), ready);
    expect(elementA.status).toBe('destroyed');
    stopA();
  });

  it('dispatches Android confirm, update, and clear to that controller view', async () => {
    Platform.OS = 'android';
    const clientA = createStripeClient({ publishableKey: 'pk_embedded_a' });
    const clientB = createStripeClient({
      publishableKey: 'pk_embedded_b',
      stripeAccountId: 'acct_b',
    });
    const elementA = await createEmbeddedPaymentElement(clientA, ready);
    const elementB = await createEmbeddedPaymentElement(clientB, ready);
    expect(elementA.status).toBe('ready');
    expect(elementB.status).toBe('ready');
    expect(embeddedPaymentElementViewProps(elementA)?.client).toEqual(
      resolveClientArgs(clientA)
    );
    expect(embeddedPaymentElementViewProps(elementB)?.client).toEqual(
      resolveClientArgs(clientB)
    );
    const viewA = {
      confirm: jest.fn(),
      update: jest.fn(),
      clear: jest.fn(),
    };
    const viewB = {
      confirm: jest.fn(),
      update: jest.fn(),
      clear: jest.fn(),
    };
    const detachA = attachEmbeddedPaymentElementView(elementA, viewA);
    attachEmbeddedPaymentElementView(elementB, viewB);

    const confirming = elementA.confirm();
    expect(viewA.confirm).toHaveBeenCalledTimes(1);
    expect(viewB.confirm).not.toHaveBeenCalled();
    DeviceEventEmitter.emit('embeddedPaymentElementFormSheetConfirmComplete', {
      status: 'canceled',
      confirmSurfaceId:
        embeddedPaymentElementViewProps(elementB)?.configuration
          .confirmSurfaceId,
    });
    DeviceEventEmitter.emit('embeddedPaymentElementFormSheetConfirmComplete', {
      status: 'completed',
      confirmSurfaceId:
        embeddedPaymentElementViewProps(elementA)?.configuration
          .confirmSurfaceId,
    });
    await expect(confirming).resolves.toEqual({ status: 'completed' });

    const updating = elementA.update({
      mode: {
        type: 'payment',
        amount: 20,
        currencyCode: 'USD',
        captureMethod: 'Automatic',
      },
    });
    expect(viewA.update).toHaveBeenCalledWith(
      expect.stringContaining('"amount":20')
    );
    expect(viewB.update).not.toHaveBeenCalled();
    const updateRequestId = JSON.parse(
      viewA.update.mock.calls[0][0]
    ).updateRequestId;
    DeviceEventEmitter.emit('embeddedPaymentElementUpdateComplete', {
      status: 'canceled',
      confirmSurfaceId:
        embeddedPaymentElementViewProps(elementB)?.configuration
          .confirmSurfaceId,
      updateRequestId,
    });
    DeviceEventEmitter.emit('embeddedPaymentElementUpdateComplete', {
      status: 'succeeded',
      confirmSurfaceId:
        embeddedPaymentElementViewProps(elementA)?.configuration
          .confirmSurfaceId,
      updateRequestId,
    });
    await expect(updating).resolves.toBe('succeeded');
    expect(embeddedPaymentElementViewProps(elementA)?.client).toEqual(
      resolveClientArgs(clientA)
    );

    await elementB.clear();
    expect(viewB.clear).toHaveBeenCalledTimes(1);
    expect(viewA.clear).not.toHaveBeenCalled();

    detachA();
    await expect(elementA.confirm()).rejects.toMatchObject({
      message: 'Unable to find Android embedded payment element view!',
    });
    await elementB.clear();
    expect(viewB.clear).toHaveBeenCalledTimes(2);
    expect(native.confirmEmbeddedPaymentElement).not.toHaveBeenCalled();
    expect(native.clearEmbeddedPaymentOption).not.toHaveBeenCalled();
  });

  it('pairs each overlapping Android update with its own completion', async () => {
    Platform.OS = 'android';
    const element = await createEmbeddedPaymentElement(client(), ready);
    const surface = embeddedSurfaceId();
    const view = { confirm: jest.fn(), update: jest.fn(), clear: jest.fn() };
    attachEmbeddedPaymentElementView(element, view);
    const amount = (value: number) => ({
      mode: {
        type: 'payment' as const,
        amount: value,
        currencyCode: 'USD',
        captureMethod: 'Automatic' as const,
      },
    });
    const sent = (index: number) =>
      JSON.parse(view.update.mock.calls[index][0]);
    const complete = (payload: Record<string, unknown>) =>
      DeviceEventEmitter.emit('embeddedPaymentElementUpdateComplete', {
        confirmSurfaceId: surface,
        ...payload,
      });
    const committedAmount = async (index: number) => {
      const followUp = element.update({});
      const body = sent(index);
      complete({ status: 'succeeded', updateRequestId: body.updateRequestId });
      await expect(followUp).resolves.toBe('succeeded');
      return body.mode.amount;
    };

    const updateA = element.update(amount(200));
    const updateB = element.update(amount(300));
    const idA = sent(0).updateRequestId;
    const idB = sent(1).updateRequestId;
    expect(typeof idA).toBe('string');
    expect(idA).not.toBe(idB);
    expect(sent(0).mode.amount).toBe(200);
    expect(sent(1).mode.amount).toBe(300);
    let bSettled = false;
    void updateB.then(() => {
      bSettled = true;
    });
    complete({ status: 'succeeded', updateRequestId: idA });
    await expect(updateA).resolves.toBe('canceled');
    await settled();
    expect(bSettled).toBe(false);
    complete({
      status: 'failed',
      message: 'configure failed',
      updateRequestId: idB,
    });
    await expect(updateB).resolves.toBe('failed');
    expect(await committedAmount(2)).toBe(1099);

    const updateC = element.update(amount(200));
    const updateD = element.update(amount(300));
    const idC = sent(3).updateRequestId;
    const idD = sent(4).updateRequestId;
    let cSettled = false;
    void updateC.then(() => {
      cSettled = true;
    });
    DeviceEventEmitter.emit('embeddedPaymentElementUpdateComplete', {
      status: 'succeeded',
      confirmSurfaceId: 'embedded-other',
      updateRequestId: idC,
    });
    await settled();
    expect(cSettled).toBe(false);
    complete({ status: 'failed', updateRequestId: idC });
    complete({ status: 'succeeded', updateRequestId: idD });
    await expect(updateC).resolves.toBe('canceled');
    await expect(updateD).resolves.toBe('succeeded');
    expect(await committedAmount(5)).toBe(300);
  });

  it('settles an in-flight Android update as canceled on destroy', async () => {
    Platform.OS = 'android';
    const element = await createEmbeddedPaymentElement(client(), ready);
    const update = jest.fn();
    attachEmbeddedPaymentElementView(element, {
      confirm: () => undefined,
      clear: () => undefined,
      update,
    });
    const before = embeddedEmitter().listenerCount(
      'embeddedPaymentElementUpdateComplete'
    );
    const updating = element.update({
      mode: {
        type: 'payment',
        amount: 3,
        currencyCode: 'USD',
        captureMethod: 'Automatic',
      },
    });
    const surface = embeddedSurfaceId();
    const handler = jest.fn();
    const stop = subscribeEmbeddedLoadFailure(surface, handler);
    await element.destroy();
    await expect(updating).resolves.toBe('canceled');
    expect(
      embeddedEmitter().listenerCount('embeddedPaymentElementUpdateComplete')
    ).toBe(before);
    DeviceEventEmitter.emit('embeddedPaymentElementUpdateComplete', {
      status: 'succeeded',
      confirmSurfaceId: surface,
      updateRequestId: JSON.parse(update.mock.calls[0][0]).updateRequestId,
    });
    await expect(updating).resolves.toBe('canceled');
    expect(element.status).toBe('destroyed');
    DeviceEventEmitter.emit('embeddedPaymentElementLoadingFailed', {
      message: 'after canceled update',
      confirmSurfaceId: surface,
      failureKind: 'configure',
    });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler.mock.calls[0][0]).toMatchObject({
      message: 'after canceled update',
    });
    stop();
  });

  it('resolves an Android confirm from a completion that arrives after destroy', async () => {
    Platform.OS = 'android';
    const element = await createEmbeddedPaymentElement(client(), ready);
    const surface =
      embeddedPaymentElementViewProps(element)?.configuration.confirmSurfaceId;
    attachEmbeddedPaymentElementView(element, {
      confirm: () => undefined,
      clear: () => undefined,
      update: () => undefined,
    });
    const confirming = element.confirm();
    await element.destroy();
    DeviceEventEmitter.emit('embeddedPaymentElementFormSheetConfirmComplete', {
      status: 'completed',
      confirmSurfaceId: surface,
    });
    await expect(confirming).resolves.toEqual({ status: 'completed' });
  });

  it('ignores a view attachment when the hook has no controller', () => {
    const element = {
      status: 'loading' as const,
      error: null,
      confirm: async () => ({ status: 'canceled' as const }),
      update: async () => 'failed' as const,
      clear: async () => undefined,
      reload: async () => undefined,
      controller: null,
    };
    const detach = attachEmbeddedPaymentElementView(element, {
      confirm: () => undefined,
      clear: () => undefined,
      update: () => undefined,
    });
    detach();
    expect(embeddedPaymentElementViewProps(element)).toBeNull();
  });

  it('keeps the newer Android view when an older mount detaches', async () => {
    Platform.OS = 'android';
    const element = await createEmbeddedPaymentElement(client(), ready);
    const stale = attachEmbeddedPaymentElementView(element, {
      confirm: () => {
        throw new Error('stale confirm');
      },
      clear: () => undefined,
      update: () => undefined,
    });
    const current = attachEmbeddedPaymentElementView(element, {
      confirm: () => {
        throw new Error('current confirm');
      },
      clear: () => undefined,
      update: () => {
        throw new Error('current update');
      },
    });
    stale();
    await expect(element.confirm()).rejects.toThrow('current confirm');
    await expect(
      element.update({
        mode: {
          type: 'payment',
          amount: 1,
          currencyCode: 'USD',
          captureMethod: 'Automatic',
        },
      })
    ).resolves.toBe('failed');
    current();
    await expect(element.confirm()).rejects.toMatchObject({
      message: 'Unable to find Android embedded payment element view!',
    });
    await expect(element.clear()).rejects.toMatchObject({
      message: 'Unable to find Android embedded payment element view!',
    });
  });

  it('ignores payment option, row selection, and custom payment method events from another Android view', async () => {
    Platform.OS = 'android';
    const onOptionA = jest.fn();
    const onOptionB = jest.fn();
    const onSelectA = jest.fn();
    const onSelectB = jest.fn();
    const customA = jest.fn();
    const customB = jest.fn((_method, _billing, done) => {
      done({ status: 'completed' });
    });
    const elementA = await createEmbeddedPaymentElement(client(), {
      ...ready,
      onPaymentOptionChange: onOptionA,
      rowSelectionBehavior: {
        type: 'immediateAction',
        onSelectPaymentOption: onSelectA,
      },
      customPaymentMethodConfiguration: {
        customPaymentMethods: [{ id: 'cpmt_a' }],
        confirmCustomPaymentMethodCallback: customA,
      },
    });
    const elementB = await createEmbeddedPaymentElement(client(), {
      ...ready,
      onPaymentOptionChange: onOptionB,
      rowSelectionBehavior: {
        type: 'immediateAction',
        onSelectPaymentOption: onSelectB,
      },
      customPaymentMethodConfiguration: {
        customPaymentMethods: [{ id: 'cpmt_b' }],
        confirmCustomPaymentMethodCallback: customB,
      },
    });
    expect(elementA.status).toBe('ready');
    expect(elementB.status).toBe('ready');
    const surfaceA =
      embeddedPaymentElementViewProps(elementA)?.configuration.confirmSurfaceId;
    const surfaceB =
      embeddedPaymentElementViewProps(elementB)?.configuration.confirmSurfaceId;
    expect(surfaceA).toEqual(expect.any(String));
    expect(surfaceB).toEqual(expect.any(String));
    expect(surfaceA).not.toBe(surfaceB);

    DeviceEventEmitter.emit('embeddedPaymentElementDidUpdatePaymentOption', {
      confirmSurfaceId: surfaceB,
      paymentOption: { label: 'Bank', image: 'bank' },
    });
    DeviceEventEmitter.emit('embeddedPaymentElementDidUpdatePaymentOption', {
      paymentOption: { label: 'Stolen', image: 'x' },
    });
    expect(elementA.paymentOption).toBeUndefined();
    expect(onOptionA).not.toHaveBeenCalled();
    expect(elementB.paymentOption).toEqual({ label: 'Bank', image: 'bank' });
    expect(onOptionB).toHaveBeenCalledTimes(1);

    DeviceEventEmitter.emit('embeddedPaymentElementDidUpdatePaymentOption', {
      confirmSurfaceId: surfaceA,
      paymentOption: { label: 'Card', image: 'card' },
    });
    expect(elementA.paymentOption).toEqual({ label: 'Card', image: 'card' });
    expect(elementB.paymentOption).toEqual({ label: 'Bank', image: 'bank' });

    DeviceEventEmitter.emit(
      'embeddedPaymentElementRowSelectionImmediateAction',
      { confirmSurfaceId: surfaceB }
    );
    DeviceEventEmitter.emit(
      'embeddedPaymentElementRowSelectionImmediateAction'
    );
    expect(onSelectA).not.toHaveBeenCalled();
    expect(onSelectB).toHaveBeenCalledTimes(1);

    DeviceEventEmitter.emit('onCustomPaymentMethodConfirmHandlerCallback', {
      confirmSurfaceId: surfaceB,
      customPaymentMethod: { id: 'cpmt_b' },
      billingDetails: { name: 'Bea' },
    });
    DeviceEventEmitter.emit('onCustomPaymentMethodConfirmHandlerCallback', {
      customPaymentMethod: { id: 'cpmt_stolen' },
    });
    await settled();
    expect(customA).not.toHaveBeenCalled();
    expect(customB).toHaveBeenCalledWith(
      { id: 'cpmt_b' },
      { name: 'Bea' },
      expect.any(Function)
    );
    expect(native.customPaymentMethodResultCallback).toHaveBeenCalledWith({
      status: 'completed',
      confirmSurfaceId: surfaceB,
    });
  });

  it('keeps an Android element ready when another create fails', async () => {
    Platform.OS = 'android';
    const first = await createEmbeddedPaymentElement(client(), ready);
    native.createEmbeddedPaymentElement.mockRejectedValueOnce(
      new Error('second failed')
    );
    await expect(
      createEmbeddedPaymentElement(client(), ready)
    ).rejects.toMatchObject({ message: 'second failed' });
    expect(first.status).toBe('ready');
    const view = {
      confirm: jest.fn(() => {
        DeviceEventEmitter.emit(
          'embeddedPaymentElementFormSheetConfirmComplete',
          {
            status: 'completed',
            confirmSurfaceId:
              embeddedPaymentElementViewProps(first)?.configuration
                .confirmSurfaceId,
          }
        );
      }),
      update: jest.fn(),
      clear: jest.fn(),
    };
    attachEmbeddedPaymentElementView(first, view);
    await expect(first.confirm()).resolves.toEqual({ status: 'completed' });
    expect(view.confirm).toHaveBeenCalledTimes(1);
  });

  it('does not supersede a newer element when an older create finishes later', async () => {
    const resolvers: Array<(value: null) => void> = [];
    native.createEmbeddedPaymentElement.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvers.push(resolve);
        })
    );
    const olderConfirm = jest.fn(async () => ({
      clientSecret: 'pi_old_secret_aaa',
    }));
    const newerConfirm = jest.fn(async () => ({
      clientSecret: 'pi_new_secret_bbb',
    }));
    const olderPromise = createEmbeddedPaymentElement(client(), {
      ...ready,
      intent: { ...ready.intent, onConfirm: olderConfirm },
    });
    const newerPromise = createEmbeddedPaymentElement(client(), {
      ...ready,
      intent: { ...ready.intent, onConfirm: newerConfirm },
    });
    const finishOlder = resolvers[0];
    const finishNewer = resolvers[1];
    if (finishOlder == null || finishNewer == null) {
      throw new Error('missing create');
    }
    finishNewer(null);
    const newer = await newerPromise;
    finishOlder(null);
    await expect(olderPromise).rejects.toMatchObject({
      message: 'This Embedded Payment Element is no longer active.',
    });
    expect(newer.status).toBe('ready');
    DeviceEventEmitter.emit(confirmHandlerEvent, {
      confirmSurfaceId:
        embeddedPaymentElementViewProps(newer)?.configuration.confirmSurfaceId,
      confirmRequestId: 'req-embedded',
      paymentMethod: { id: 'pm_new' },
      shouldSavePaymentMethod: false,
    });
    await settled();
    expect(olderConfirm).not.toHaveBeenCalled();
    expect(newerConfirm).toHaveBeenCalledTimes(1);
    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      confirmRequestId: 'req-embedded',
      clientSecret: 'pi_new_secret_bbb',
    });
  });

  it('does not let a failed newer create make an older element current', async () => {
    const currentConfirm = jest.fn(async () => ({
      clientSecret: 'pi_current_secret_aaa',
    }));
    const current = await createEmbeddedPaymentElement(client(), {
      ...ready,
      intent: { ...ready.intent, onConfirm: currentConfirm },
    });
    const currentSurface = embeddedSurfaceId();
    let finishOlder: (value: null) => void = () => undefined;
    native.createEmbeddedPaymentElement.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishOlder = resolve;
        })
    );
    const olderConfirm = jest.fn(async () => ({
      clientSecret: 'pi_older_secret_bbb',
    }));
    const older = createEmbeddedPaymentElement(client(), {
      ...ready,
      intent: { ...ready.intent, onConfirm: olderConfirm },
    });
    native.createEmbeddedPaymentElement.mockRejectedValueOnce(
      new Error('newer failed')
    );
    await expect(
      createEmbeddedPaymentElement(client(), ready)
    ).rejects.toMatchObject({ message: 'newer failed' });
    finishOlder(null);
    await expect(older).rejects.toMatchObject({
      code: 'Failed',
      message: 'This Embedded Payment Element is no longer active.',
    });
    expect(current.status).toBe('ready');
    await expect(current.confirm()).resolves.toEqual({ status: 'completed' });
    expect(native.confirmEmbeddedPaymentElement).toHaveBeenCalledTimes(1);
    expect(native.confirmEmbeddedPaymentElement).toHaveBeenCalledWith(
      -1,
      currentSurface
    );
    DeviceEventEmitter.emit(confirmHandlerEvent, {
      confirmSurfaceId: currentSurface,
      confirmRequestId: 'req-embedded',
      paymentMethod: { id: 'pm_current' },
      shouldSavePaymentMethod: false,
    });
    await settled();
    expect(olderConfirm).not.toHaveBeenCalled();
    expect(currentConfirm).toHaveBeenCalledTimes(1);
    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      confirmRequestId: 'req-embedded',
      clientSecret: 'pi_current_secret_aaa',
    });
  });

  it('fails closed when an iOS element is superseded', async () => {
    const firstConfirm = jest.fn(async () => ({
      clientSecret: 'pi_first_secret_aaa',
    }));
    const secondConfirm = jest.fn(async () => ({
      clientSecret: 'pi_second_secret_bbb',
    }));
    const first = await createEmbeddedPaymentElement(client(), {
      ...ready,
      intent: { ...ready.intent, onConfirm: firstConfirm },
    });
    const second = await createEmbeddedPaymentElement(client(), {
      ...ready,
      intent: { ...ready.intent, onConfirm: secondConfirm },
    });
    expect(first.status).toBe('destroyed');
    expect(second.status).toBe('ready');
    await expect(first.confirm()).rejects.toMatchObject({
      code: 'Failed',
      message: 'This Embedded Payment Element has been destroyed.',
    });
    await expect(first.update()).rejects.toMatchObject({
      message: 'This Embedded Payment Element has been destroyed.',
    });
    await expect(first.clear()).rejects.toMatchObject({
      message: 'This Embedded Payment Element has been destroyed.',
    });
    expect(native.confirmEmbeddedPaymentElement).not.toHaveBeenCalled();
    expect(native.updateEmbeddedPaymentElement).not.toHaveBeenCalled();
    expect(native.clearEmbeddedPaymentOption).not.toHaveBeenCalled();
    await expect(second.confirm()).resolves.toEqual({ status: 'completed' });
    expect(native.confirmEmbeddedPaymentElement).toHaveBeenCalledTimes(1);
    expect(native.confirmEmbeddedPaymentElement).toHaveBeenCalledWith(
      -1,
      embeddedPaymentElementViewProps(second)?.configuration.confirmSurfaceId
    );
    emitEmbeddedConfirm({
      paymentMethod: { id: 'pm_live' },
      shouldSavePaymentMethod: true,
    });
    await settled();
    expect(firstConfirm).not.toHaveBeenCalled();
    expect(secondConfirm).toHaveBeenCalledTimes(1);
    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      confirmRequestId: 'req-embedded',
      clientSecret: 'pi_second_secret_bbb',
    });
  });

  it('keeps an iOS element ready when another create fails', async () => {
    const firstConfirm = jest.fn(async () => ({
      clientSecret: 'pi_first_secret_aaa',
    }));
    const first = await createEmbeddedPaymentElement(client(), {
      ...ready,
      intent: { ...ready.intent, onConfirm: firstConfirm },
    });
    const firstSurface = embeddedSurfaceId();
    native.createEmbeddedPaymentElement.mockRejectedValueOnce(
      new Error('second failed')
    );
    await expect(
      createEmbeddedPaymentElement(client(), ready)
    ).rejects.toMatchObject({ message: 'second failed' });
    expect(first.status).toBe('ready');
    await expect(first.confirm()).resolves.toEqual({ status: 'completed' });
    expect(native.confirmEmbeddedPaymentElement).toHaveBeenCalledTimes(1);
    DeviceEventEmitter.emit(confirmHandlerEvent, {
      confirmSurfaceId: firstSurface,
      confirmRequestId: 'req-embedded',
      paymentMethod: { id: 'pm_old' },
      shouldSavePaymentMethod: false,
    });
    await settled();
    expect(firstConfirm).toHaveBeenCalledTimes(1);
    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      confirmRequestId: 'req-embedded',
      clientSecret: 'pi_first_secret_aaa',
    });
  });

  it('does not retire the live element when the next options are invalid', async () => {
    const element = await createEmbeddedPaymentElement(client(), ready);
    await expect(
      createEmbeddedPaymentElement(client(), {
        ...ready,
        merchantDisplayName: '',
      })
    ).rejects.toMatchObject({
      message: 'merchantDisplayName cannot be empty or null.',
    });
    expect(element.status).toBe('ready');
    await expect(element.confirm()).resolves.toEqual({ status: 'completed' });
    expect(native.confirmEmbeddedPaymentElement).toHaveBeenCalledTimes(1);
  });

  it('throws a StripeError for a null client and leaves the live element ready', async () => {
    const element = await createEmbeddedPaymentElement(client(), ready);
    let caught: unknown;
    try {
      await createEmbeddedPaymentElement(
        null as unknown as StripeClient,
        ready
      );
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(StripeError);
    expect(caught).not.toBeInstanceOf(TypeError);
    expect(caught).toMatchObject({
      code: 'Failed',
      message: 'A StripeClient is required.',
    });
    expect(native.createEmbeddedPaymentElement).toHaveBeenCalledTimes(1);
    expect(element.status).toBe('ready');
    await expect(element.confirm()).resolves.toEqual({ status: 'completed' });
  });

  it('answers native when onConfirm or confirmHandler throws synchronously', async () => {
    const onConfirm = jest.fn(() => {
      throw new Error('sync confirm');
    });
    await createEmbeddedPaymentElement(client(), {
      ...ready,
      intent: { ...ready.intent, onConfirm },
    });
    emitEmbeddedConfirm({
      paymentMethod: { id: 'pm_sync' },
      shouldSavePaymentMethod: false,
    });
    await settled();
    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      confirmRequestId: 'req-embedded',
      error: {
        code: 'Failed',
        message: 'sync confirm',
        localizedMessage: 'sync confirm',
      },
    });

    const confirmHandler = jest.fn(() => {
      throw 'nope';
    });
    await createEmbeddedPaymentElement(client(), {
      ...ready,
      intent: {
        ...ready.intent,
        onConfirm: undefined,
        confirmHandler,
      },
    });
    native.intentCreationCallback.mockClear();
    emitEmbeddedConfirm({
      paymentMethod: { id: 'pm_handler' },
      shouldSavePaymentMethod: true,
    });
    await settled();
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(confirmHandler).toHaveBeenCalledTimes(1);
    expect(native.intentCreationCallback).toHaveBeenCalledTimes(1);
    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      confirmRequestId: 'req-embedded',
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
    const element = await createEmbeddedPaymentElement(client(), {
      ...ready,
      intent: { ...ready.intent, onConfirm },
    });
    emitEmbeddedConfirm({
      paymentMethod: { id: 'pm_late' },
      shouldSavePaymentMethod: false,
    });
    expect(onConfirm).toHaveBeenCalledTimes(1);
    await element.destroy();
    resolveConfirm({ clientSecret: 'pi_late_secret_value' });
    await settled();
    expect(native.intentCreationCallback).toHaveBeenCalledTimes(1);
    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      confirmRequestId: 'req-embedded',
      error: {
        code: 'Failed',
        message: 'This Embedded Payment Element is no longer active.',
        localizedMessage: 'This Embedded Payment Element is no longer active.',
      },
    });
  });

  it('calls intentCreationCallback when a confirm event arrives after destroy', async () => {
    const onConfirm = jest.fn(async () => ({
      clientSecret: 'pi_should_not_send',
    }));
    const element = await createEmbeddedPaymentElement(client(), {
      ...ready,
      intent: { ...ready.intent, onConfirm },
    });
    await element.destroy();
    DeviceEventEmitter.emit(confirmHandlerEvent, {
      confirmSurfaceId: 'embedded-other',
      confirmRequestId: 'req-other',
      paymentMethod: { id: 'pm_other' },
      shouldSavePaymentMethod: false,
    });
    emitEmbeddedConfirm({
      paymentMethod: { id: 'pm_after' },
      shouldSavePaymentMethod: false,
    });
    await settled();
    expect(onConfirm).not.toHaveBeenCalled();
    expect(native.intentCreationCallback).toHaveBeenCalledTimes(1);
    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      confirmRequestId: 'req-embedded',
      error: {
        code: 'Failed',
        message: 'This Embedded Payment Element is no longer active.',
        localizedMessage: 'This Embedded Payment Element is no longer active.',
      },
    });
    expect(native.intentCreationCallback).toHaveBeenCalledWith(
      expect.not.objectContaining({ clientSecret: expect.anything() })
    );
  });

  it('answers native when a confirmation token handler throws synchronously', async () => {
    const confirmationTokenConfirmHandler = jest.fn(() => {
      throw new Error('sync token');
    });
    await createEmbeddedPaymentElement(client(), {
      ...ready,
      intent: {
        ...ready.intent,
        onConfirm: undefined,
        confirmationTokenConfirmHandler,
      },
    });
    emitEmbeddedConfirmationToken({
      confirmationToken: { id: 'ct_sync' },
    });
    await settled();
    expect(confirmationTokenConfirmHandler).toHaveBeenCalledTimes(1);
    expect(native.confirmationTokenCreationCallback).toHaveBeenCalledTimes(1);
    expect(native.confirmationTokenCreationCallback).toHaveBeenCalledWith({
      confirmRequestId: 'req-embedded',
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
    await createEmbeddedPaymentElement(client(), {
      ...ready,
      customPaymentMethodConfiguration: { confirmCustomPaymentMethodCallback },
    });
    const surface = embeddedSurfaceId();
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
    await createEmbeddedPaymentElement(client(), {
      ...ready,
      customPaymentMethodConfiguration: {
        confirmCustomPaymentMethodCallback: stringHandler,
      },
    });
    const stringSurface = embeddedSurfaceId();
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
    await createEmbeddedPaymentElement(client(), {
      ...ready,
      customPaymentMethodConfiguration: { confirmCustomPaymentMethodCallback },
    });
    const surface = embeddedSurfaceId();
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

  it('preserves client_mismatch from an iOS embedded update', async () => {
    const element = await createEmbeddedPaymentElement(client(), ready);
    native.updateEmbeddedPaymentElement.mockResolvedValueOnce({
      error: {
        code: 'Failed',
        stripeErrorCode: 'client_mismatch',
        message: 'Embedded update used a different client.',
      },
    });
    await expect(element.update()).rejects.toMatchObject({
      code: 'Failed',
      stripeErrorCode: 'client_mismatch',
      message: 'Embedded update used a different client.',
    });
    native.updateEmbeddedPaymentElement.mockRejectedValueOnce({
      code: 'Failed',
      stripeErrorCode: 'client_mismatch',
      message: 'Embedded update rejected a different client.',
    });
    await expect(
      element.update({
        mode: {
          type: 'payment',
          amount: 4,
          currencyCode: 'USD',
          captureMethod: 'Automatic',
        },
      })
    ).rejects.toMatchObject({
      code: 'Failed',
      stripeErrorCode: 'client_mismatch',
      message: 'Embedded update rejected a different client.',
    });
    expect(element.status).toBe('ready');
  });

  it('preserves client_mismatch from an Android embedded update', async () => {
    Platform.OS = 'android';
    const element = await createEmbeddedPaymentElement(client(), ready);
    attachEmbeddedPaymentElementView(element, {
      confirm: () => undefined,
      clear: () => undefined,
      update: (intentJson: string) => {
        DeviceEventEmitter.emit('embeddedPaymentElementUpdateComplete', {
          confirmSurfaceId:
            embeddedPaymentElementViewProps(element)?.configuration
              .confirmSurfaceId,
          updateRequestId: JSON.parse(intentJson).updateRequestId,
          error: {
            code: 'Failed',
            stripeErrorCode: 'client_mismatch',
            message: 'Android embedded update used a different client.',
          },
        });
      },
    });
    await expect(
      element.update({
        mode: {
          type: 'payment',
          amount: 8,
          currencyCode: 'USD',
          captureMethod: 'Automatic',
        },
      })
    ).rejects.toMatchObject({
      code: 'Failed',
      stripeErrorCode: 'client_mismatch',
      message: 'Android embedded update used a different client.',
    });
    expect(native.updateEmbeddedPaymentElement).not.toHaveBeenCalled();
  });

  it('does not emit onConfirmHandlerCallback when an embedded element is retired', async () => {
    const warm = await createEmbeddedPaymentElement(client(), ready);
    await warm.destroy();
    const heard = jest.fn();
    const subscription = embeddedEmitter().addListener(
      'onConfirmHandlerCallback',
      heard
    );
    const emit = jest.spyOn(DeviceEventEmitter, 'emit');
    const element = await createEmbeddedPaymentElement(client(), ready);
    await element.destroy();
    subscription.remove();
    expect(emit).not.toHaveBeenCalledWith(
      'onConfirmHandlerCallback',
      expect.anything()
    );
    expect(heard).not.toHaveBeenCalled();
    emit.mockRestore();
  });

  it('returns confirm listener counts to the starting count after repeated create and destroy', async () => {
    const events = [
      'onConfirmHandlerCallback',
      'onConfirmationTokenHandlerCallback',
      'onCustomPaymentMethodConfirmHandlerCallback',
    ];
    const warm = await createEmbeddedPaymentElement(client(), {
      ...ready,
      intent: {
        ...ready.intent,
        onConfirm: async () => ({ clientSecret: 'pi_warm_secret_aaa' }),
      },
    });
    await warm.destroy();
    const baseline = events.map((event) =>
      embeddedEmitter().listenerCount(event)
    );
    for (let cycle = 0; cycle < 4; cycle += 1) {
      const element = await createEmbeddedPaymentElement(client(), {
        ...ready,
        intent: {
          ...ready.intent,
          onConfirm: async () => ({ clientSecret: 'pi_cycle_secret_aaa' }),
        },
      });
      await element.destroy();
    }
    events.forEach((event, index) => {
      expect(embeddedEmitter().listenerCount(event)).toBe(baseline[index]);
    });
  });

  it('forgets the oldest retired surface and still answers a newer one', async () => {
    const surfaces: string[] = [];
    for (let index = 0; index < 34; index += 1) {
      await createEmbeddedPaymentElement(client(), ready);
      surfaces.push(embeddedSurfaceId());
    }
    native.intentCreationCallback.mockClear();
    DeviceEventEmitter.emit(confirmHandlerEvent, {
      confirmSurfaceId: surfaces[0],
      confirmRequestId: 'req-old',
      paymentMethod: { id: 'pm_old' },
      shouldSavePaymentMethod: false,
    });
    await settled();
    expect(native.intentCreationCallback).not.toHaveBeenCalled();

    const kept = surfaces[surfaces.length - 2];
    DeviceEventEmitter.emit(confirmHandlerEvent, {
      confirmSurfaceId: kept,
      confirmRequestId: 'req-kept',
      paymentMethod: { id: 'pm_kept' },
      shouldSavePaymentMethod: false,
    });
    await settled();
    expect(native.intentCreationCallback).toHaveBeenCalledTimes(1);
    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      confirmRequestId: 'req-kept',
      error: {
        code: 'Failed',
        message: 'This Embedded Payment Element is no longer active.',
        localizedMessage: 'This Embedded Payment Element is no longer active.',
      },
    });
  });
});
