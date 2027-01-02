import { TurboModuleRegistry } from 'react-native';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import {
  FailedError,
  createStripeClient,
  useStripeClient,
  type StripeClient,
} from '@stripe/react-native-core';
import { useFlowController } from '../src';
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

const option = { label: 'Visa •••• 4242', image: 'img' };

function client(): StripeClient {
  return createStripeClient({ publishableKey: 'pk_test_flow_controller_hook' });
}

const configuration: CreatePaymentSheetOptions = {
  paymentIntentClientSecret: 'pi_123_secret_456',
  merchantDisplayName: 'Example Ltd.',
};

beforeEach(() => {
  native.initPaymentSheet.mockReset();
  native.presentPaymentSheet.mockReset();
  native.confirmPaymentSheetPayment.mockReset();
  native.initPaymentSheet.mockResolvedValue([]);
  native.presentPaymentSheet.mockResolvedValue({
    paymentOption: option,
    didCancel: false,
  });
  native.confirmPaymentSheetPayment.mockResolvedValue([]);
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

describe('useFlowController', () => {
  const stripe = client();
  const getConfiguration = async () => configuration;

  it('loads then becomes ready', async () => {
    const { result } = renderHook(() =>
      useFlowController({
        client: stripe,
        getConfiguration,
      })
    );
    expect(result.current.status).toBe('loading');
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(native.initPaymentSheet.mock.calls[0][0].customFlow).toBe(true);
  });

  it('reports idle when enabled is false', async () => {
    const { result } = renderHook(() =>
      useFlowController({
        client: stripe,
        enabled: false,
        getConfiguration,
      })
    );
    expect(result.current.status).toBe('idle');
    await expect(result.current.reload()).rejects.toBeInstanceOf(FailedError);
  });

  it('reports a missing client', async () => {
    const { result } = renderHook(() =>
      useFlowController({
        getConfiguration,
      })
    );
    expect(result.current.status).toBe('error');
    expect(result.current.error).toBeInstanceOf(FailedError);
  });

  it('becomes selected after present and stays selected after cancel', async () => {
    const { result } = renderHook(() =>
      useFlowController({
        client: stripe,
        getConfiguration,
      })
    );
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => {
      await result.current.present();
    });
    await waitFor(() => expect(result.current.status).toBe('selected'));
    expect(result.current.paymentOption).toEqual(option);

    native.presentPaymentSheet.mockResolvedValueOnce({
      paymentOption: option,
      didCancel: true,
    });
    await act(async () => {
      await expect(result.current.present()).resolves.toEqual({
        status: 'canceled',
      });
    });
    await waitFor(() => expect(result.current.status).toBe('selected'));
    expect(result.current.paymentOption).toEqual(option);
  });

  it('stays selected after a failed present and a failed confirm', async () => {
    const { result } = renderHook(() =>
      useFlowController({
        client: stripe,
        getConfiguration,
      })
    );
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => {
      await result.current.present();
    });
    await waitFor(() => expect(result.current.status).toBe('selected'));

    native.presentPaymentSheet.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'Another sheet is on screen' },
    });
    await act(async () => {
      await expect(result.current.present()).resolves.toMatchObject({
        status: 'failed',
      });
    });
    await waitFor(() => expect(result.current.status).toBe('selected'));
    expect(result.current.paymentOption).toEqual(option);

    native.confirmPaymentSheetPayment.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'The payment failed' },
    });
    await act(async () => {
      await expect(result.current.confirm()).resolves.toMatchObject({
        status: 'failed',
      });
    });
    await waitFor(() => expect(result.current.status).toBe('selected'));
    expect(result.current.paymentOption).toEqual(option);
  });

  it('goes back to selected after a canceled confirm', async () => {
    const { result } = renderHook(() =>
      useFlowController({
        client: stripe,
        getConfiguration,
      })
    );
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => {
      await result.current.present();
    });
    native.confirmPaymentSheetPayment.mockResolvedValueOnce({
      error: {
        code: 'Canceled',
        message: 'The payment flow has been canceled',
      },
    });
    await act(async () => {
      await expect(result.current.confirm()).resolves.toEqual({
        status: 'canceled',
      });
    });
    await waitFor(() => expect(result.current.status).toBe('selected'));
  });

  it('keeps confirming when a second confirm fails at once', async () => {
    let finish!: (value: unknown) => void;
    native.confirmPaymentSheetPayment.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    const { result } = renderHook(() =>
      useFlowController({
        client: stripe,
        getConfiguration,
      })
    );
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => {
      await result.current.present();
    });
    let first!: Promise<unknown>;
    act(() => {
      first = result.current.confirm();
    });
    await waitFor(() => expect(result.current.status).toBe('confirming'));
    await expect(result.current.confirm()).resolves.toMatchObject({
      status: 'failed',
    });
    expect(result.current.status).toBe('confirming');
    await act(async () => {
      finish([]);
      await first;
    });
    await waitFor(() => expect(result.current.status).toBe('idle'));
    expect(result.current.error).toBeNull();
  });

  it('reloads the configuration', async () => {
    const { result } = renderHook(() =>
      useFlowController({
        client: stripe,
        getConfiguration,
      })
    );
    await waitFor(() => expect(result.current.status).toBe('ready'));
    let pending!: Promise<void>;
    act(() => {
      pending = result.current.reload();
    });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await pending;
    expect(native.initPaymentSheet).toHaveBeenCalledTimes(2);
  });

  it('returns failed from present while not ready', async () => {
    const pending = () =>
      new Promise<CreatePaymentSheetOptions>(() => undefined);
    const { result } = renderHook(() =>
      useFlowController({
        client: stripe,
        getConfiguration: pending,
      })
    );
    await expect(result.current.present()).resolves.toMatchObject({
      status: 'failed',
    });
  });
});
