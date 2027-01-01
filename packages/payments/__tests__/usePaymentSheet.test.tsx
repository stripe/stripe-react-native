import { TurboModuleRegistry } from 'react-native';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import {
  FailedError,
  createStripeClient,
  useStripeClient,
  type StripeClient,
} from '@stripe/react-native-core';
import { usePaymentSheet } from '../src';
import type { CreatePaymentSheetOptions } from '../src';
import type { PaymentSheet } from '@stripe/stripe-react-native';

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
  return createStripeClient({ publishableKey: 'pk_test_payment_sheet_hook' });
}

const configuration: CreatePaymentSheetOptions = {
  paymentIntentClientSecret: 'pi_123_secret_456',
  merchantDisplayName: 'Example Ltd.',
};

const intentConfiguration: CreatePaymentSheetOptions = {
  merchantDisplayName: 'Example Ltd.',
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

beforeEach(() => {
  native.initPaymentSheet.mockReset();
  native.presentPaymentSheet.mockReset();
  native.initPaymentSheet.mockResolvedValue([]);
  native.presentPaymentSheet.mockResolvedValue([]);
  native.intentCreationCallback.mockResolvedValue(undefined);
  contextClient.mockReturnValue(null);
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
  const stripe = client();
  const getConfiguration = async () => configuration;

  it('loads then becomes ready', async () => {
    const { result } = renderHook(() =>
      usePaymentSheet({
        client: stripe,
        getConfiguration,
      })
    );
    expect(result.current.status).toBe('loading');
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(native.initPaymentSheet).toHaveBeenCalled();
  });

  it('reports idle when enabled is false', async () => {
    const { result } = renderHook(() =>
      usePaymentSheet({
        client: stripe,
        enabled: false,
        getConfiguration,
      })
    );
    expect(result.current.status).toBe('idle');
    expect(native.initPaymentSheet).not.toHaveBeenCalled();
    await expect(result.current.reload()).rejects.toBeInstanceOf(FailedError);
  });

  it('reports a missing client', async () => {
    const { result } = renderHook(() =>
      usePaymentSheet({
        getConfiguration,
      })
    );
    expect(result.current.status).toBe('error');
    expect(result.current.error).toBeInstanceOf(FailedError);
  });

  it('presents through the hook', async () => {
    const { result } = renderHook(() =>
      usePaymentSheet({
        client: stripe,
        getConfiguration,
      })
    );
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => {
      await expect(result.current.present()).resolves.toEqual({
        status: 'completed',
      });
    });
    await waitFor(() => expect(result.current.status).toBe('idle'));
    expect(result.current.error).toBeNull();
  });

  it('reloads the configuration', async () => {
    const reloadConfiguration = jest
      .fn()
      .mockResolvedValueOnce(configuration)
      .mockResolvedValueOnce({
        ...configuration,
        merchantDisplayName: 'Reloaded',
      });
    const { result } = renderHook(() =>
      usePaymentSheet({
        client: stripe,
        getConfiguration: reloadConfiguration,
      })
    );
    await waitFor(() => expect(result.current.status).toBe('ready'));
    let pending!: Promise<void>;
    act(() => {
      pending = result.current.reload();
    });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await pending;
    expect(reloadConfiguration).toHaveBeenCalledTimes(2);
    expect(native.initPaymentSheet).toHaveBeenCalledTimes(2);
  });

  it('destroys a load that finishes after unmount', async () => {
    let finish!: (value: unknown) => void;
    native.initPaymentSheet.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    const onConfirm = jest.fn(async () => ({
      clientSecret: 'pi_deferred_secret',
    }));
    const { unmount } = renderHook(() =>
      usePaymentSheet({
        client: stripe,
        getConfiguration: async () => ({
          ...intentConfiguration,
          intent: {
            ...intentConfiguration.intent!,
            onConfirm,
          },
        }),
      })
    );
    await waitFor(() => expect(native.initPaymentSheet).toHaveBeenCalled());
    const sheetId = native.initPaymentSheet.mock.calls[0][0].sheetId;
    unmount();
    await act(async () => {
      finish([]);
      await Promise.resolve();
    });
    native.intentCreationCallback.mockResolvedValue(undefined);
    listeners.onConfirmHandlerCallback.forEach((handler) =>
      handler({
        sheetId,
        requestId: 'req-late',
        paymentMethod: {},
        shouldSavePaymentMethod: false,
      })
    );
    await waitFor(() =>
      expect(native.intentCreationCallback).toHaveBeenCalledWith(
        expect.objectContaining({
          requestId: 'req-late',
          error: expect.objectContaining({
            message: 'This Payment Sheet is no longer active.',
          }),
        })
      )
    );
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('returns failed from present while not ready', async () => {
    const pending = () =>
      new Promise<CreatePaymentSheetOptions>(() => undefined);
    const { result } = renderHook(() =>
      usePaymentSheet({
        client: stripe,
        getConfiguration: pending,
      })
    );
    await expect(result.current.present()).resolves.toMatchObject({
      status: 'failed',
    });
  });

  it('keeps presenting when a second present fails at once', async () => {
    let resolvePresent!: (value: unknown) => void;
    native.presentPaymentSheet.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolvePresent = resolve;
        })
    );
    const { result } = renderHook(() =>
      usePaymentSheet({
        client: stripe,
        getConfiguration,
      })
    );
    await waitFor(() => expect(result.current.status).toBe('ready'));
    let first!: Promise<unknown>;
    act(() => {
      first = result.current.present();
    });
    await waitFor(() => expect(result.current.status).toBe('presenting'));
    await expect(result.current.present()).resolves.toMatchObject({
      status: 'failed',
    });
    expect(result.current.status).toBe('presenting');
    await act(async () => {
      resolvePresent([]);
      await first;
    });
    await waitFor(() => expect(result.current.status).toBe('idle'));
    expect(result.current.error).toBeNull();
  });
});
