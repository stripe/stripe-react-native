import { TurboModuleRegistry } from 'react-native';
import { act, renderHook } from '@testing-library/react-native';
import {
  CanceledError,
  FailedError,
  createStripeClient,
  resolveClientArgs,
  useStripeClient,
  type StripeClient,
} from '@stripe/react-native-core';
import { useCreatePlatformPayPaymentMethod } from '../src';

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
  createPlatformPayPaymentMethod: jest.fn(),
};

const paymentMethod = { id: 'pm_wallet' };
const google = {
  testEnv: true,
  merchantCountryCode: 'US',
  currencyCode: 'USD',
};
const params = { googlePay: google };

function client(publishableKey: string): StripeClient {
  return createStripeClient({ publishableKey });
}

beforeEach(() => {
  contextClient.mockReset();
  contextClient.mockReturnValue(null);
  native.createPlatformPayPaymentMethod.mockReset();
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

describe('useCreatePlatformPayPaymentMethod', () => {
  it('creates a PaymentMethod with the client from context when none is passed', async () => {
    native.createPlatformPayPaymentMethod.mockResolvedValue({ paymentMethod });
    const stripe = client('pk_context');
    contextClient.mockReturnValue(stripe);
    const { result } = renderHook(() => useCreatePlatformPayPaymentMethod());
    expect(result.current.status).toBe('idle');
    expect(result.current.error).toBeNull();
    await act(async () => {
      await expect(
        result.current.createPlatformPayPaymentMethod(params)
      ).resolves.toEqual({ paymentMethod });
    });
    expect(result.current.status).toBe('idle');
    expect(result.current.error).toBeNull();
    expect(native.createPlatformPayPaymentMethod).toHaveBeenCalledWith(
      { fromPaymentsApi: true, googlePay: google },
      false,
      resolveClientArgs(stripe)
    );
  });

  it('returns to idle after success and after a cancel', async () => {
    const stripe = client('pk_cancel_idle');
    native.createPlatformPayPaymentMethod.mockResolvedValueOnce({
      paymentMethod,
      shippingContact: {
        name: { givenName: 'Ada' },
        postalAddress: { postalCode: '94111' },
      },
    });
    const { result } = renderHook(() =>
      useCreatePlatformPayPaymentMethod({ client: stripe })
    );
    await act(async () => {
      await expect(
        result.current.createPlatformPayPaymentMethod(params)
      ).resolves.toEqual({
        paymentMethod,
        shippingContact: {
          name: { givenName: 'Ada' },
          postalAddress: { postalCode: '94111' },
        },
      });
    });
    expect(result.current.status).toBe('idle');

    native.createPlatformPayPaymentMethod.mockResolvedValueOnce({
      error: { code: 'Canceled', message: 'The payment has been canceled' },
    });
    await act(async () => {
      await expect(
        result.current.createPlatformPayPaymentMethod(params)
      ).rejects.toBeInstanceOf(CanceledError);
    });
    expect(result.current.status).toBe('idle');
    expect(result.current.error).toBeNull();
  });

  it('sets error after a failed call and idle after a later success', async () => {
    const stripe = client('pk_retry');
    native.createPlatformPayPaymentMethod.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'Google Pay failed.' },
    });
    const { result } = renderHook(() =>
      useCreatePlatformPayPaymentMethod({ client: stripe })
    );
    await act(async () => {
      await result.current
        .createPlatformPayPaymentMethod(params)
        .catch(() => undefined);
    });
    expect(result.current.status).toBe('error');
    expect(result.current.error).toMatchObject({
      message: 'Google Pay failed.',
    });

    native.createPlatformPayPaymentMethod.mockResolvedValueOnce({
      paymentMethod,
    });
    await act(async () => {
      await expect(
        result.current.createPlatformPayPaymentMethod(params)
      ).resolves.toEqual({ paymentMethod });
    });
    expect(result.current.status).toBe('idle');
    expect(result.current.error).toBeNull();
  });

  it('throws FailedError when no client is available', async () => {
    const { result } = renderHook(() => useCreatePlatformPayPaymentMethod());
    let caught: unknown;
    await act(async () => {
      try {
        await result.current.createPlatformPayPaymentMethod(params);
      } catch (error) {
        caught = error;
      }
    });
    expect(caught).toBeInstanceOf(FailedError);
    expect((caught as FailedError).message).toBe(
      'createPlatformPayPaymentMethod requires a StripeClient. Pass { client } or mount StripeClientProvider.'
    );
    expect(result.current.status).toBe('error');
    expect(result.current.error).toBe(caught);
    expect(native.createPlatformPayPaymentMethod).not.toHaveBeenCalled();
  });

  it('keeps loading when a second call fails because one is already open', async () => {
    let resolveFirst: (value: unknown) => void = () => undefined;
    let started: () => void = () => undefined;
    const nativeStarted = new Promise<void>((resolve) => {
      started = resolve;
    });
    native.createPlatformPayPaymentMethod.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFirst = resolve;
          started();
        })
    );
    native.createPlatformPayPaymentMethod.mockResolvedValueOnce({
      error: {
        code: 'Failed',
        message: 'A Google Pay request is already in progress.',
      },
    });
    const stripe = client('pk_second');
    const { result } = renderHook(() =>
      useCreatePlatformPayPaymentMethod({ client: stripe })
    );
    let first: Promise<unknown> = Promise.resolve();
    act(() => {
      first = result.current.createPlatformPayPaymentMethod(params);
    });
    await act(async () => {
      await nativeStarted;
    });
    expect(result.current.status).toBe('loading');
    await act(async () => {
      await expect(
        result.current.createPlatformPayPaymentMethod(params)
      ).rejects.toBeInstanceOf(FailedError);
    });
    expect(result.current.status).toBe('loading');
    expect(result.current.error).toBeNull();
    expect(native.createPlatformPayPaymentMethod).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolveFirst({ paymentMethod });
      await expect(first).resolves.toEqual({ paymentMethod });
    });
    expect(result.current.status).toBe('idle');
  });

  it('still settles the promise after unmount during a call', async () => {
    let resolveNative: (value: unknown) => void = () => undefined;
    let started: () => void = () => undefined;
    const nativeStarted = new Promise<void>((resolve) => {
      started = resolve;
    });
    native.createPlatformPayPaymentMethod.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveNative = resolve;
          started();
        })
    );
    const stripe = client('pk_unmount');
    const { result, unmount } = renderHook(() =>
      useCreatePlatformPayPaymentMethod({ client: stripe })
    );
    let pending: Promise<unknown> = Promise.resolve();
    act(() => {
      pending = result.current.createPlatformPayPaymentMethod(params);
    });
    await act(async () => {
      await nativeStarted;
    });
    expect(result.current.status).toBe('loading');
    unmount();
    await act(async () => {
      resolveNative({ paymentMethod });
      await expect(pending).resolves.toEqual({ paymentMethod });
    });
    expect(native.createPlatformPayPaymentMethod).toHaveBeenCalledTimes(1);
  });
});
