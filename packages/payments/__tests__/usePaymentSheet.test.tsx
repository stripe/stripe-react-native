import { DeviceEventEmitter, TurboModuleRegistry } from 'react-native';
import { act, renderHook } from '@testing-library/react-native';
import {
  FailedError,
  createStripeClient,
  resolveClientArgs,
  useStripeClient,
  type StripeClient,
} from '@stripe/react-native-core';
import { useFlowController, usePaymentSheet } from '../src';
import type { CreatePaymentSheetOptions } from '../src';

jest.mock('@stripe/react-native-core', () => {
  const actual = jest.requireActual('@stripe/react-native-core');
  return {
    ...actual,
    useStripeClient: jest.fn(() => null),
  };
});

const contextClient = useStripeClient as jest.MockedFunction<
  typeof useStripeClient
>;
const getEnforcing = TurboModuleRegistry.getEnforcing.bind(TurboModuleRegistry);

const native = {
  initPaymentSheet: jest.fn(),
  presentPaymentSheet: jest.fn(),
  confirmPaymentSheetPayment: jest.fn(),
  resetPaymentSheetCustomer: jest.fn(),
  intentCreationCallback: jest.fn(),
  confirmationTokenCreationCallback: jest.fn(),
  customPaymentMethodResultCallback: jest.fn(),
  configureOrderTracking: jest.fn(),
  addListener: jest.fn(),
  removeListeners: jest.fn(),
};

const ready: CreatePaymentSheetOptions = {
  merchantDisplayName: 'Example Ltd.',
  paymentIntentClientSecret: 'pi_abc_secret_xyz',
  returnURL: 'myapp://stripe-redirect',
};

function client(publishableKey: string): StripeClient {
  return createStripeClient({ publishableKey });
}

beforeEach(() => {
  contextClient.mockReset();
  contextClient.mockReturnValue(null);
  Object.values(native).forEach((method) => method.mockReset());
  native.initPaymentSheet.mockResolvedValue({});
  native.presentPaymentSheet.mockResolvedValue({});
  native.confirmPaymentSheetPayment.mockResolvedValue({});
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

describe('usePaymentSheet', () => {
  it('stays idle until enabled and then loads the provider client', async () => {
    const stripe = client('pk_context');
    contextClient.mockReturnValue(stripe);
    const getConfiguration = jest.fn(async () => ready);
    const { result, rerender } = renderHook(
      (props: { enabled: boolean }) =>
        usePaymentSheet({ enabled: props.enabled, getConfiguration }),
      { initialProps: { enabled: false } }
    );
    expect(result.current.status).toBe('idle');
    expect(result.current.error).toBeNull();
    expect(getConfiguration).not.toHaveBeenCalled();
    rerender({ enabled: true });
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    expect(native.initPaymentSheet).toHaveBeenCalledWith(
      expect.objectContaining({ customFlow: false }),
      resolveClientArgs(stripe)
    );
  });

  it('prefers the client passed to the hook', async () => {
    const outer = client('pk_outer');
    const inner = client('pk_inner');
    contextClient.mockReturnValue(outer);
    const { result } = renderHook(() =>
      usePaymentSheet({
        client: inner,
        enabled: true,
        getConfiguration: async () => ready,
      })
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(native.initPaymentSheet).toHaveBeenCalledWith(
      expect.objectContaining({ customFlow: false }),
      resolveClientArgs(inner)
    );
    expect(result.current.status).toBe('ready');
    expect(result.current.error).toBeNull();
  });

  it('reports a load failure and a missing client', async () => {
    const stripe = client('pk_load_error');
    const { result } = renderHook(() =>
      usePaymentSheet({
        client: stripe,
        getConfiguration: async () => {
          throw new FailedError('merchantDisplayName cannot be empty or null.');
        },
      })
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('error');
    expect(result.current.error).toBeInstanceOf(FailedError);
    expect(result.current.error?.message).toBe(
      'merchantDisplayName cannot be empty or null.'
    );

    const missing = renderHook(() =>
      usePaymentSheet({ getConfiguration: async () => ready })
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(missing.result.current.status).toBe('error');
    expect(missing.result.current.error).toMatchObject({
      message:
        'usePaymentSheet requires a StripeClient. Pass { client } or mount StripeClientProvider.',
    });
    await expect(missing.result.current.present()).rejects.toMatchObject({
      message: 'Payment Sheet is not ready.',
    });
    await expect(missing.result.current.update()).rejects.toMatchObject({
      message: 'Payment Sheet is not ready.',
    });
  });

  it('wraps a non-error load failure', async () => {
    const stripe = client('pk_wrap');
    const { result } = renderHook(() =>
      usePaymentSheet({
        client: stripe,
        getConfiguration: async () => {
          throw 'nope';
        },
      })
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.error).toMatchObject({
      code: 'Failed',
      message: 'The operation failed',
    });
  });

  it('presents, updates, and reloads', async () => {
    const stripe = client('pk_present');
    const getConfiguration = jest.fn(async () => ready);
    let release: (value: object) => void = () => undefined;
    native.presentPaymentSheet.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = resolve;
        })
    );
    const { result } = renderHook(() =>
      usePaymentSheet({ client: stripe, getConfiguration })
    );
    await act(async () => {
      await Promise.resolve();
    });
    let presented: Promise<unknown> = Promise.resolve();
    act(() => {
      presented = result.current.present({ timeout: 10 });
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('presenting');
    await expect(result.current.present()).rejects.toMatchObject({
      message: 'Payment Sheet is not ready.',
    });
    await expect(result.current.update()).rejects.toMatchObject({
      message: 'Payment Sheet is not ready.',
    });
    await act(async () => {
      release({});
      await presented;
    });
    expect(result.current.status).toBe('ready');
    await expect(presented).resolves.toEqual({ status: 'completed' });
    expect(native.presentPaymentSheet).toHaveBeenCalledWith({ timeout: 10 });

    native.presentPaymentSheet.mockRejectedValueOnce(new Error('sheet closed'));
    await act(async () => {
      await expect(result.current.present()).rejects.toMatchObject({
        message: 'sheet closed',
      });
    });
    expect(result.current.status).toBe('error');

    await act(async () => {
      result.current.reload();
      await Promise.resolve();
    });
    expect(getConfiguration).toHaveBeenCalledTimes(2);
    expect(result.current.status).toBe('ready');
    await expect(result.current.update()).rejects.toMatchObject({
      message:
        'update is not supported when the sheet was created with a client secret.',
    });
  });

  it('destroys the sheet when configuration resolves after unmount', async () => {
    const stripe = client('pk_unmount');
    let resolveConfiguration: (value: CreatePaymentSheetOptions) => void = () =>
      undefined;
    const onConfirm = jest.fn(async () => ({ clientSecret: 'pi_late_secret' }));
    const { unmount } = renderHook(() =>
      usePaymentSheet({
        client: stripe,
        getConfiguration: () =>
          new Promise((resolve) => {
            resolveConfiguration = resolve;
          }),
      })
    );
    unmount();
    await act(async () => {
      resolveConfiguration({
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
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(native.initPaymentSheet).toHaveBeenCalledTimes(1);
    native.intentCreationCallback.mockClear();
    DeviceEventEmitter.emit('onConfirmHandlerCallback', {
      paymentMethod: { id: 'pm_late' },
      shouldSavePaymentMethod: false,
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(onConfirm).not.toHaveBeenCalled();
    expect(native.intentCreationCallback).not.toHaveBeenCalled();
  });

  it('rejects present and update immediately while disabled', async () => {
    const stripe = client('pk_disabled');
    const { result, rerender } = renderHook(
      (props: { enabled: boolean }) =>
        usePaymentSheet({
          client: stripe,
          enabled: props.enabled,
          getConfiguration: async () => ready,
        }),
      { initialProps: { enabled: true } }
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    rerender({ enabled: false });
    expect(result.current.status).toBe('idle');
    await expect(result.current.present()).rejects.toMatchObject({
      message: 'Payment Sheet is disabled.',
    });
    await expect(result.current.update()).rejects.toMatchObject({
      message: 'Payment Sheet is disabled.',
    });
  });

  it('ignores a load error that arrives after unmount', async () => {
    const stripe = client('pk_unmount_error');
    let rejectConfiguration: (error: Error) => void = () => undefined;
    const { unmount } = renderHook(() =>
      usePaymentSheet({
        client: stripe,
        getConfiguration: () =>
          new Promise((_resolve, reject) => {
            rejectConfiguration = reject;
          }),
      })
    );
    unmount();
    await act(async () => {
      rejectConfiguration(new FailedError('late'));
      await Promise.resolve();
    });
    expect(native.initPaymentSheet).not.toHaveBeenCalled();
  });
});

describe('useFlowController', () => {
  it('selects a payment option, confirms, and reloads from context', async () => {
    const stripe = client('pk_flow');
    contextClient.mockReturnValue(stripe);
    native.initPaymentSheet.mockResolvedValue({
      paymentOption: { label: 'Card', image: 'img' },
    });
    const { result } = renderHook(() =>
      useFlowController({
        getConfiguration: async () => ({
          merchantDisplayName: 'Example Ltd.',
          returnURL: 'myapp://stripe-redirect',
          intent: {
            mode: {
              type: 'payment',
              amount: 100,
              currencyCode: 'usd',
              captureMethod: 'Automatic',
            },
            onConfirm: async () => ({ clientSecret: 'pi_new_secret_value' }),
          },
        }),
      })
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('selected');
    expect(result.current.paymentOption).toEqual({
      label: 'Card',
      image: 'img',
    });
    expect(native.initPaymentSheet).toHaveBeenCalledWith(
      expect.objectContaining({ customFlow: true }),
      resolveClientArgs(stripe)
    );

    native.presentPaymentSheet.mockResolvedValueOnce({
      paymentOption: { label: 'Visa', image: 'visa' },
    });
    await act(async () => {
      await expect(result.current.present()).resolves.toEqual({
        status: 'selected',
        paymentOption: { label: 'Visa', image: 'visa' },
      });
    });
    expect(result.current.status).toBe('selected');
    expect(result.current.paymentOption).toEqual({
      label: 'Visa',
      image: 'visa',
    });

    let release: (value: object) => void = () => undefined;
    native.confirmPaymentSheetPayment.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        })
    );
    let confirming: Promise<unknown> = Promise.resolve();
    act(() => {
      confirming = result.current.confirm();
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('confirming');
    await act(async () => {
      release({});
      await confirming;
    });
    expect(result.current.status).toBe('ready');

    native.presentPaymentSheet.mockResolvedValueOnce({
      paymentOption: { label: 'Visa', image: 'visa' },
    });
    await act(async () => {
      await result.current.present();
    });
    native.confirmPaymentSheetPayment.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'confirm failed' },
    });
    await act(async () => {
      await expect(result.current.confirm()).resolves.toEqual({
        status: 'failed',
        error: expect.objectContaining({ message: 'confirm failed' }),
      });
    });
    expect(result.current.status).toBe('selected');

    native.confirmPaymentSheetPayment.mockResolvedValueOnce({
      paymentOption: { label: 'Bank', image: 'bank' },
    });
    await act(async () => {
      await result.current.confirm();
    });
    expect(result.current.status).toBe('selected');
    expect(result.current.paymentOption).toEqual({
      label: 'Bank',
      image: 'bank',
    });

    await act(async () => {
      await result.current.update({
        mode: {
          type: 'payment',
          amount: 250,
          currencyCode: 'usd',
          captureMethod: 'Automatic',
        },
      });
    });
    expect(native.initPaymentSheet).toHaveBeenLastCalledWith(
      expect.objectContaining({
        intentConfiguration: expect.objectContaining({
          mode: {
            type: 'payment',
            amount: 250,
            currencyCode: 'usd',
            captureMethod: 'Automatic',
          },
        }),
      }),
      resolveClientArgs(stripe)
    );
  });

  it('returns to ready when confirm fails without a payment option', async () => {
    const stripe = client('pk_flow_fail');
    const { result } = renderHook(() =>
      useFlowController({
        client: stripe,
        getConfiguration: async () => ({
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
        }),
      })
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    native.presentPaymentSheet.mockResolvedValueOnce({});
    await act(async () => {
      await expect(result.current.present()).resolves.toEqual({
        status: 'completed',
      });
    });
    expect(result.current.status).toBe('ready');
    await expect(result.current.confirm()).rejects.toMatchObject({
      message: 'Payment Sheet is not ready to confirm.',
    });
  });

  it('sets error when confirm rejects', async () => {
    const stripe = client('pk_flow_throw');
    native.initPaymentSheet.mockResolvedValue({
      paymentOption: { label: 'Card', image: 'img' },
    });
    const { result } = renderHook(() =>
      useFlowController({
        client: stripe,
        getConfiguration: async () => ({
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
        }),
      })
    );
    await act(async () => {
      await Promise.resolve();
    });
    native.confirmPaymentSheetPayment.mockRejectedValueOnce(
      new Error('native confirm')
    );
    await act(async () => {
      await expect(result.current.confirm()).rejects.toMatchObject({
        message: 'native confirm',
      });
    });
    expect(result.current.status).toBe('error');
    expect(result.current.error).toMatchObject({ message: 'native confirm' });
  });

  it('names useFlowController when the client is missing', async () => {
    const { result } = renderHook(() =>
      useFlowController({ getConfiguration: async () => ready })
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.error).toMatchObject({
      message:
        'useFlowController requires a StripeClient. Pass { client } or mount StripeClientProvider.',
    });
    await expect(result.current.confirm()).rejects.toMatchObject({
      message: 'Payment Sheet is not ready to confirm.',
    });
  });
});
