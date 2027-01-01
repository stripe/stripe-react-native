import { Platform, TurboModuleRegistry } from 'react-native';
import {
  FailedError,
  createStripeClient,
  type StripeClient,
} from '@stripe/react-native-core';
import type { PaymentSheet } from '@stripe/stripe-react-native';
import { createEmbeddedPaymentElement } from '../src';
import {
  embeddedLoadError,
  embeddedPaymentElementBinding,
} from '../src/embeddedPaymentElement';
import type { CreateEmbeddedPaymentElementOptions } from '../src';

const getEnforcing = TurboModuleRegistry.getEnforcing.bind(TurboModuleRegistry);

type Handler = (event: Record<string, unknown>) => void;

const listeners: Record<string, Handler[]> = {
  onConfirmHandlerCallback: [],
  onConfirmationTokenHandlerCallback: [],
  onCustomPaymentMethodConfirmHandlerCallback: [],
  onEmbeddedPaymentElementDidUpdateHeight: [],
  onEmbeddedPaymentElementDidUpdatePaymentOption: [],
  onEmbeddedPaymentElementLoadingFailed: [],
  onEmbeddedPaymentElementConfirmComplete: [],
  onEmbeddedPaymentElementUpdateComplete: [],
  onEmbeddedPaymentElementRowSelectionImmediateAction: [],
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
  createEmbeddedPaymentElement: jest.fn(),
  confirmEmbeddedPaymentElement: jest.fn(),
  updateEmbeddedPaymentElement: jest.fn(),
  clearEmbeddedPaymentOption: jest.fn(),
  intentCreationCallback: jest.fn(),
  confirmationTokenCreationCallback: jest.fn(),
  customPaymentMethodResultCallback: jest.fn(),
  onConfirmHandlerCallback: emitter('onConfirmHandlerCallback'),
  onConfirmationTokenHandlerCallback: emitter(
    'onConfirmationTokenHandlerCallback'
  ),
  onCustomPaymentMethodConfirmHandlerCallback: emitter(
    'onCustomPaymentMethodConfirmHandlerCallback'
  ),
  onEmbeddedPaymentElementDidUpdateHeight: emitter(
    'onEmbeddedPaymentElementDidUpdateHeight'
  ),
  onEmbeddedPaymentElementDidUpdatePaymentOption: emitter(
    'onEmbeddedPaymentElementDidUpdatePaymentOption'
  ),
  onEmbeddedPaymentElementLoadingFailed: emitter(
    'onEmbeddedPaymentElementLoadingFailed'
  ),
  onEmbeddedPaymentElementConfirmComplete: emitter(
    'onEmbeddedPaymentElementConfirmComplete'
  ),
  onEmbeddedPaymentElementUpdateComplete: emitter(
    'onEmbeddedPaymentElementUpdateComplete'
  ),
  onEmbeddedPaymentElementRowSelectionImmediateAction: emitter(
    'onEmbeddedPaymentElementRowSelectionImmediateAction'
  ),
};

function client(): StripeClient {
  return createStripeClient({ publishableKey: 'pk_test_embedded' });
}

const options: CreateEmbeddedPaymentElementOptions = {
  merchantDisplayName: 'Example Ltd.',
  returnURL: 'myapp://stripe-redirect',
  intent: {
    mode: {
      type: 'payment',
      amount: 1099,
      currencyCode: 'USD',
      captureMethod: 'Automatic' as PaymentSheet.CaptureMethod,
    },
    onConfirm: async () => ({ clientSecret: 'pi_embedded_secret' }),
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
  native.createEmbeddedPaymentElement.mockResolvedValue(undefined);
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

describe('createEmbeddedPaymentElement', () => {
  it('sends the same confirmSurfaceId, the client, and the payments marker', async () => {
    const element = await createEmbeddedPaymentElement(client(), options);
    expect(native.createEmbeddedPaymentElement).toHaveBeenCalledTimes(1);
    const [intent, configuration] =
      native.createEmbeddedPaymentElement.mock.calls[0];
    expect(intent.confirmSurfaceId).toEqual(expect.any(String));
    expect(intent.confirmHandler).toBe(true);
    expect(intent.onConfirm).toBeUndefined();
    expect(configuration.confirmSurfaceId).toBe(intent.confirmSurfaceId);
    expect(configuration.paymentsTypedEvents).toBe(true);
    expect(configuration.client).toEqual({
      publishableKey: 'pk_test_embedded',
    });
    await element.destroy();
  });

  it('gives two module instances different element ids', async () => {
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
        const { createEmbeddedPaymentElement: create } =
          require('../src') as typeof import('../src');
        await create(client(), options);
        const calls = native.createEmbeddedPaymentElement.mock.calls;
        ids.push(calls[calls.length - 1][0].confirmSurfaceId);
      });
    }

    expect(ids[0]).toEqual(expect.stringMatching(/^embedded-/));
    expect(ids[1]).toEqual(expect.stringMatching(/^embedded-/));
    expect(ids[0]).not.toBe(ids[1]);
  });

  it.each([null, undefined])(
    'throws a StripeError for a %s client',
    async (missing) => {
      await expect(
        createEmbeddedPaymentElement(missing as never, options)
      ).rejects.toBeInstanceOf(FailedError);
    }
  );

  it('sends confirmWith confirmationToken as confirmationTokenConfirmHandler', async () => {
    const element = await createEmbeddedPaymentElement(client(), {
      ...options,
      intent: { ...options.intent, confirmWith: 'confirmationToken' },
    });
    const intent = native.createEmbeddedPaymentElement.mock.calls[0][0];
    expect(intent.confirmationTokenConfirmHandler).toBe(true);
    expect(intent.confirmHandler).toBeUndefined();
    await element.destroy();
  });

  it('answers onConfirm for this element and ignores a Payment Sheet event', async () => {
    const onConfirm = jest.fn(async () => ({
      clientSecret: 'pi_from_server',
    }));
    const element = await createEmbeddedPaymentElement(client(), {
      ...options,
      intent: { ...options.intent, onConfirm },
    });
    const sheetId =
      native.createEmbeddedPaymentElement.mock.calls[0][0].confirmSurfaceId;

    emit('onConfirmHandlerCallback', {
      sheetId: 'payment-sheet-1',
      requestId: 'req-sheet',
      paymentMethod: { id: 'pm_sheet' },
      shouldSavePaymentMethod: false,
    });
    emit('onConfirmHandlerCallback', {
      sheetId,
      requestId: 'req-embedded',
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
      requestId: 'req-embedded',
    });
    await element.destroy();
  });

  it('returns failed for a second confirm and for a destroyed element', async () => {
    let finish: (value: unknown) => void = () => undefined;
    native.confirmEmbeddedPaymentElement.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    const element = await createEmbeddedPaymentElement(client(), options);
    const first = element.confirm();
    await expect(element.confirm()).resolves.toEqual({
      status: 'failed',
      error: expect.objectContaining({
        message: 'A payment confirmation is already in progress.',
      }),
    });
    finish({ status: 'completed' });
    await expect(first).resolves.toEqual({ status: 'completed' });
    await element.destroy();
    await expect(element.confirm()).resolves.toEqual({
      status: 'failed',
      error: expect.objectContaining({
        message:
          'This Embedded Payment Element was destroyed. Check the PaymentIntent or SetupIntent status before retrying.',
      }),
    });
  });

  it('answers an open confirm when destroy runs', async () => {
    native.confirmEmbeddedPaymentElement.mockImplementation(
      () => new Promise(() => undefined)
    );
    const element = await createEmbeddedPaymentElement(client(), options);
    const pending = element.confirm();
    await element.destroy();
    await expect(pending).resolves.toEqual({
      status: 'failed',
      error: expect.objectContaining({
        message:
          'This Embedded Payment Element was destroyed. Check the PaymentIntent or SetupIntent status before retrying.',
      }),
    });
  });

  it('sends one update at a time and cancels the one it replaces', async () => {
    let finishFirst: (value: unknown) => void = () => undefined;
    native.updateEmbeddedPaymentElement
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishFirst = resolve;
          })
      )
      .mockResolvedValueOnce({ status: 'succeeded' });
    const element = await createEmbeddedPaymentElement(client(), options);
    const first = element.update({
      mode: {
        type: 'payment',
        amount: 2099,
        currencyCode: 'USD',
        captureMethod: 'Automatic' as PaymentSheet.CaptureMethod,
      },
    });
    const second = element.update({
      mode: {
        type: 'payment',
        amount: 3099,
        currencyCode: 'USD',
        captureMethod: 'Automatic' as PaymentSheet.CaptureMethod,
      },
    });
    const third = element.update({
      mode: {
        type: 'payment',
        amount: 4099,
        currencyCode: 'USD',
        captureMethod: 'Automatic' as PaymentSheet.CaptureMethod,
      },
    });
    await expect(second).resolves.toBe('canceled');
    finishFirst({ status: 'succeeded' });
    await expect(first).resolves.toBe('succeeded');
    await expect(third).resolves.toBe('succeeded');
    expect(native.updateEmbeddedPaymentElement).toHaveBeenCalledTimes(2);
    const lastIntent = native.updateEmbeddedPaymentElement.mock.calls[1][0];
    expect(lastIntent.mode.amount).toBe(4099);
    expect(lastIntent.confirmSurfaceId).toBe(
      native.createEmbeddedPaymentElement.mock.calls[0][0].confirmSurfaceId
    );
    await element.destroy();
  });

  it('clears native first and then reports a null payment option', async () => {
    const onPaymentOptionChange = jest.fn();
    const element = await createEmbeddedPaymentElement(client(), {
      ...options,
      onPaymentOptionChange,
    });
    const confirmSurfaceId =
      native.createEmbeddedPaymentElement.mock.calls[0][1].confirmSurfaceId;
    emit('onEmbeddedPaymentElementDidUpdatePaymentOption', {
      confirmSurfaceId,
      paymentOption: { label: 'Card', image: '', paymentMethodType: 'card' },
    });
    expect(element.paymentOption?.label).toBe('Card');
    await element.clear();
    expect(native.clearEmbeddedPaymentOption).toHaveBeenCalledWith(
      -1,
      confirmSurfaceId
    );
    expect(element.paymentOption).toBeNull();
    expect(onPaymentOptionChange).toHaveBeenLastCalledWith(null);
    await element.destroy();
  });

  it('does not send applePay.setOrderTracking to native', async () => {
    const element = await createEmbeddedPaymentElement(client(), {
      ...options,
      applePay: {
        merchantCountryCode: 'US',
        setOrderTracking: () => undefined,
      } as never,
    });
    const configuration = native.createEmbeddedPaymentElement.mock.calls[0][1];
    expect(configuration.applePay).toEqual({ merchantCountryCode: 'US' });
    expect(configuration.applePay.setOrderTracking).toBeUndefined();
    await element.destroy();
  });

  it('throws when create reports a load failure', async () => {
    native.createEmbeddedPaymentElement.mockImplementation(
      async (_intent, configuration) => {
        emit('onEmbeddedPaymentElementLoadingFailed', {
          confirmSurfaceId: configuration.confirmSurfaceId,
          message: 'The card was declined.',
        });
      }
    );
    await expect(
      createEmbeddedPaymentElement(client(), options)
    ).rejects.toEqual(
      expect.objectContaining({ message: 'The card was declined.' })
    );
  });

  it('clears a load error after a successful update follows a failed one', async () => {
    const element = await createEmbeddedPaymentElement(client(), options);
    const confirmSurfaceId =
      native.createEmbeddedPaymentElement.mock.calls[0][1].confirmSurfaceId;
    emit('onEmbeddedPaymentElementLoadingFailed', {
      confirmSurfaceId,
      message: 'The amount is invalid.',
    });
    expect(embeddedLoadError(element)?.message).toBe('The amount is invalid.');

    native.updateEmbeddedPaymentElement.mockResolvedValueOnce({
      status: 'failed',
      error: { code: 'Failed', message: 'The amount is invalid.' },
    });
    await expect(
      element.update({
        mode: {
          type: 'payment',
          amount: 1,
          currencyCode: 'USD',
          captureMethod: 'Automatic' as PaymentSheet.CaptureMethod,
        },
      })
    ).resolves.toBe('failed');
    expect(embeddedLoadError(element)?.message).toBe('The amount is invalid.');

    native.updateEmbeddedPaymentElement.mockResolvedValueOnce({
      status: 'succeeded',
    });
    await expect(
      element.update({
        mode: {
          type: 'payment',
          amount: 2099,
          currencyCode: 'USD',
          captureMethod: 'Automatic' as PaymentSheet.CaptureMethod,
        },
      })
    ).resolves.toBe('succeeded');
    expect(embeddedLoadError(element)).toBeNull();
    await element.destroy();
  });

  it('does not call the form-sheet handler when confirm() is waiting', async () => {
    const onFormSheetConfirmComplete = jest.fn();
    native.confirmEmbeddedPaymentElement.mockImplementation(async () => {
      emit('onEmbeddedPaymentElementConfirmComplete', {
        confirmSurfaceId:
          native.createEmbeddedPaymentElement.mock.calls[0][1].confirmSurfaceId,
        status: 'completed',
      });
      return { status: 'completed' };
    });
    const element = await createEmbeddedPaymentElement(client(), {
      ...options,
      formSheetAction: {
        type: 'confirm',
        onFormSheetConfirmComplete,
      },
    });
    await expect(element.confirm()).resolves.toEqual({ status: 'completed' });
    expect(onFormSheetConfirmComplete).not.toHaveBeenCalled();
    await element.destroy();
  });

  it('answers confirmation-token, custom payment, and late embedded requests', async () => {
    const onConfirm = jest.fn(async () => ({
      clientSecret: 'pi_token_secret',
    }));
    const confirmCustomPaymentMethodCallback = jest.fn(
      (_method, _billing, complete) => {
        complete({ status: 'completed' });
      }
    );
    const element = await createEmbeddedPaymentElement(client(), {
      ...options,
      intent: {
        ...options.intent,
        confirmWith: 'confirmationToken',
        onConfirm,
      },
      customPaymentMethodConfiguration: {
        customPaymentMethods: [{ id: 'cpmt_1' }],
        confirmCustomPaymentMethodCallback,
      } as never,
    });
    const sheetId =
      native.createEmbeddedPaymentElement.mock.calls[0][0].confirmSurfaceId;

    emit('onConfirmationTokenHandlerCallback', {
      sheetId,
      requestId: 'req-token',
      confirmationToken: { id: 'ct_1' },
    });
    emit('onCustomPaymentMethodConfirmHandlerCallback', {
      sheetId,
      requestId: 'req-custom',
      customPaymentMethod: { id: 'cpmt_1' },
      billingDetails: null,
    });
    emit('onConfirmHandlerCallback', {
      sheetId: 'embedded-missing',
      requestId: 'req-late',
      paymentMethod: { id: 'pm_late' },
      shouldSavePaymentMethod: false,
    });
    emit('onConfirmationTokenHandlerCallback', {
      sheetId: 'embedded-missing',
      requestId: 'req-late-token',
      confirmationToken: { id: 'ct_late' },
    });
    emit('onCustomPaymentMethodConfirmHandlerCallback', {
      sheetId: 'embedded-missing',
      requestId: 'req-late-custom',
      customPaymentMethod: { id: 'cpmt_late' },
      billingDetails: null,
    });
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(onConfirm).toHaveBeenCalledWith({
      type: 'confirmationToken',
      confirmationToken: { id: 'ct_1' },
    });
    expect(native.confirmationTokenCreationCallback).toHaveBeenCalledWith({
      clientSecret: 'pi_token_secret',
      requestId: 'req-token',
    });
    expect(confirmCustomPaymentMethodCallback).toHaveBeenCalled();
    expect(native.intentCreationCallback).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: 'req-late' })
    );
    await element.destroy();
  });

  it('maps confirm results, height, payment option, and immediate row selection', async () => {
    const onPaymentOptionChange = jest.fn();
    const onSelectPaymentOption = jest.fn();
    const onFormSheetConfirmComplete = jest.fn();
    native.confirmEmbeddedPaymentElement
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ status: 'canceled' })
      .mockResolvedValueOnce({ status: 'failed', error: 'Card declined.' })
      .mockResolvedValueOnce({
        status: 'failed',
        error: { code: 'Failed', message: 'No funds.' },
      })
      .mockResolvedValueOnce({
        error: { code: 'Canceled', message: 'Canceled' },
      })
      .mockRejectedValueOnce({ code: 'Failed', message: 'Native failed.' });
    const element = await createEmbeddedPaymentElement(client(), {
      ...options,
      onPaymentOptionChange,
      formSheetAction: {
        type: 'confirm',
        onFormSheetConfirmComplete,
      },
      rowSelectionBehavior: {
        type: 'immediateAction',
        onSelectPaymentOption,
      },
    });
    const confirmSurfaceId =
      native.createEmbeddedPaymentElement.mock.calls[0][1].confirmSurfaceId;

    emit('onEmbeddedPaymentElementDidUpdateHeight', {
      confirmSurfaceId,
      height: 48,
    });
    emit('onEmbeddedPaymentElementDidUpdatePaymentOption', {
      confirmSurfaceId,
      paymentOption: { label: 'Visa', image: '', paymentMethodType: 'card' },
    });
    emit('onEmbeddedPaymentElementRowSelectionImmediateAction', {
      confirmSurfaceId,
    });
    emit('onEmbeddedPaymentElementConfirmComplete', {
      confirmSurfaceId,
      status: 'completed',
    });
    expect(onSelectPaymentOption).toHaveBeenCalled();
    expect(onFormSheetConfirmComplete).toHaveBeenCalledWith({
      status: 'completed',
    });
    expect(element.paymentOption?.label).toBe('Visa');

    await expect(element.confirm()).resolves.toEqual(
      expect.objectContaining({ status: 'failed' })
    );
    await expect(element.confirm()).resolves.toEqual({ status: 'canceled' });
    await expect(element.confirm()).resolves.toEqual(
      expect.objectContaining({
        status: 'failed',
        error: expect.objectContaining({ message: 'Card declined.' }),
      })
    );
    await expect(element.confirm()).resolves.toEqual(
      expect.objectContaining({ status: 'failed' })
    );
    await expect(element.confirm()).resolves.toEqual({ status: 'canceled' });
    await expect(element.confirm()).resolves.toEqual(
      expect.objectContaining({ status: 'failed' })
    );
    await element.destroy();
  });

  it('reports onConfirm and token handler errors back to native', async () => {
    const onConfirm = jest
      .fn()
      .mockRejectedValueOnce(new Error('server down'))
      .mockResolvedValueOnce({ error: { message: 'nope' } })
      .mockResolvedValueOnce({});
    const element = await createEmbeddedPaymentElement(client(), {
      ...options,
      intent: { ...options.intent, onConfirm },
    });
    const sheetId =
      native.createEmbeddedPaymentElement.mock.calls[0][0].confirmSurfaceId;
    emit('onConfirmHandlerCallback', {
      sheetId,
      requestId: 'req-throw',
      paymentMethod: { id: 'pm_1' },
      shouldSavePaymentMethod: false,
    });
    emit('onConfirmationTokenHandlerCallback', {
      sheetId,
      requestId: 'req-token-error',
      confirmationToken: { id: 'ct_1' },
    });
    emit('onConfirmationTokenHandlerCallback', {
      sheetId,
      requestId: 'req-token-empty',
      confirmationToken: { id: 'ct_2' },
    });
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(native.intentCreationCallback).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: 'req-throw' })
    );
    await element.destroy();
  });
});

describe('createEmbeddedPaymentElement on Android', () => {
  const originalOS = Platform.OS;

  beforeEach(() => {
    Platform.OS = 'android';
  });

  afterEach(() => {
    Platform.OS = originalOS;
  });

  it('confirms, updates, and clears through the mounted view', async () => {
    const view = {
      confirm: jest.fn(),
      clearPaymentOption: jest.fn(),
      update: jest.fn(),
    };
    const element = await createEmbeddedPaymentElement(client(), options);
    const binding = embeddedPaymentElementBinding(element);
    binding?.attachView(view);
    const confirmSurfaceId = binding?.confirmSurfaceId;

    const pendingConfirm = element.confirm();
    expect(view.confirm).toHaveBeenCalledTimes(1);
    emit('onEmbeddedPaymentElementConfirmComplete', {
      confirmSurfaceId,
      status: 'completed',
    });
    await expect(pendingConfirm).resolves.toEqual({ status: 'completed' });

    const pendingUpdate = element.update({
      mode: {
        type: 'payment',
        amount: 2099,
        currencyCode: 'USD',
        captureMethod: 'Automatic' as PaymentSheet.CaptureMethod,
      },
    });
    expect(view.update).toHaveBeenCalledTimes(1);
    emit('onEmbeddedPaymentElementUpdateComplete', {
      confirmSurfaceId,
      status: 'succeeded',
    });
    await expect(pendingUpdate).resolves.toBe('succeeded');

    await element.clear();
    expect(view.clearPaymentOption).toHaveBeenCalledTimes(1);
    await element.destroy();
  });

  it('fails an open update when the view unmounts', async () => {
    const view = {
      confirm: jest.fn(),
      clearPaymentOption: jest.fn(),
      update: jest.fn(),
    };
    const element = await createEmbeddedPaymentElement(client(), options);
    const binding = embeddedPaymentElementBinding(element);
    binding?.attachView(view);
    const pending = element.update({
      mode: {
        type: 'payment',
        amount: 2099,
        currencyCode: 'USD',
        captureMethod: 'Automatic' as PaymentSheet.CaptureMethod,
      },
    });
    binding?.attachView(null);
    await expect(pending).resolves.toBe('failed');
    await element.destroy();
  });
});
