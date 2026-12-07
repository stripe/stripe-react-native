import {
  DeviceEventEmitter,
  Platform,
  TurboModuleRegistry,
} from 'react-native';
import {
  FailedError,
  createStripeClient,
  resolveClientArgs,
  type StripeClient,
} from '@stripe/react-native-core';
import { createEmbeddedPaymentElement } from '../src';
import {
  attachEmbeddedPaymentElementView,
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
  [
    'onConfirmHandlerCallback',
    'onConfirmationTokenHandlerCallback',
    'onCustomPaymentMethodConfirmHandlerCallback',
    'onOrderTrackingCallback',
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

  it('throws a load failure and does not keep confirm handlers', async () => {
    const onConfirm = jest.fn(async () => ({
      clientSecret: 'pi_should_not_secret',
    }));
    native.createEmbeddedPaymentElement.mockImplementation(async () => {
      DeviceEventEmitter.emit('embeddedPaymentElementLoadingFailed', {
        message: 'bad appearance',
      });
      return null;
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
          onConfirm,
        },
      })
    ).rejects.toMatchObject({ code: 'Failed', message: 'bad appearance' });
    native.createEmbeddedPaymentElement.mockImplementation(async () => {
      DeviceEventEmitter.emit('embeddedPaymentElementLoadingFailed', {});
      return null;
    });
    await expect(
      createEmbeddedPaymentElement(client(), ready)
    ).rejects.toMatchObject({ message: 'The operation failed' });
    DeviceEventEmitter.emit('onConfirmHandlerCallback', {
      paymentMethod: { id: 'pm_123' },
      shouldSavePaymentMethod: true,
    });
    await settled();
    expect(onConfirm).not.toHaveBeenCalled();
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
    DeviceEventEmitter.emit('onConfirmHandlerCallback', {
      paymentMethod: { id: 'pm_123' },
      shouldSavePaymentMethod: true,
    });
    await settled();
    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      clientSecret: 'pi_ok_secret_value',
    });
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
      shouldSavePaymentMethod: false,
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
    DeviceEventEmitter.emit('onConfirmHandlerCallback', {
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
    DeviceEventEmitter.emit('onConfirmationTokenHandlerCallback', {
      confirmationToken: { id: 'ct_123' },
    });
    await settled();
    expect(native.confirmationTokenCreationCallback).toHaveBeenCalledWith({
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
    DeviceEventEmitter.emit('onConfirmHandlerCallback', {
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
        applePay: { merchantCountryCode: 'US' },
        customPaymentMethodConfiguration: {
          customPaymentMethods: [{ id: 'cpmt_1' }],
        },
      }),
      expect.any(Object)
    );
    DeviceEventEmitter.emit('embeddedPaymentElementFormSheetConfirmComplete', {
      status: 'completed',
    });
    DeviceEventEmitter.emit(
      'embeddedPaymentElementRowSelectionImmediateAction'
    );
    DeviceEventEmitter.emit('onCustomPaymentMethodConfirmHandlerCallback', {
      customPaymentMethod: { id: 'cpmt_1' },
      billingDetails: { name: 'Ada' },
    });
    DeviceEventEmitter.emit('onOrderTrackingCallback');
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
    DeviceEventEmitter.emit('onCustomPaymentMethodConfirmHandlerCallback', {});
    await settled();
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
    await expect(element.update()).resolves.toBe('succeeded');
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
    });
    expect(
      embeddedPaymentElementViewProps(element)?.intentConfiguration
    ).toMatchObject({
      mode: {
        type: 'payment',
        amount: 250,
        currencyCode: 'usd',
        captureMethod: 'Automatic',
      },
      confirmHandler: true,
    });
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
    expect(
      embeddedPaymentElementViewProps(element)?.intentConfiguration
    ).toMatchObject({
      mode: {
        type: 'payment',
        amount: 250,
        currencyCode: 'usd',
        captureMethod: 'Automatic',
      },
    });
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
    DeviceEventEmitter.emit('onConfirmHandlerCallback', {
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
    expect(native.clearEmbeddedPaymentOption).toHaveBeenCalledWith(-1);
    expect(live.paymentOption).toBeUndefined();
    expect(onPaymentOptionChange).toHaveBeenCalledWith(null);
  });

  it('ignores a load failure raised while an update is in flight', async () => {
    const handler = jest.fn();
    const stop = subscribeEmbeddedLoadFailure(handler);
    const element = await createEmbeddedPaymentElement(client(), ready);
    native.updateEmbeddedPaymentElement.mockImplementation(async () => {
      DeviceEventEmitter.emit('embeddedPaymentElementLoadingFailed', {
        message: 'during update',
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
      message: 'after update',
    });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler.mock.calls[0][0]).toMatchObject({ message: 'after update' });
    stop();
    await element.destroy();
  });

  it('drops an android command listener when dispatch throws and keeps the newer view', async () => {
    Platform.OS = 'android';
    const element = await createEmbeddedPaymentElement(client(), ready);
    const stale = attachEmbeddedPaymentElementView({
      confirm: () => {
        throw new Error('stale confirm');
      },
      clear: () => undefined,
      update: () => undefined,
    });
    const current = attachEmbeddedPaymentElementView({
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
    await expect(
      element.update({
        mode: {
          type: 'payment',
          amount: 2,
          currencyCode: 'USD',
          captureMethod: 'Automatic',
        },
      })
    ).rejects.toMatchObject({
      message: 'Unable to find Android embedded payment element view!',
    });
    await expect(element.clear()).rejects.toMatchObject({
      message: 'Unable to find Android embedded payment element view!',
    });
  });
});
