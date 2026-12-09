import { TurboModuleRegistry } from 'react-native';
import { act, renderHook } from '@testing-library/react-native';
import {
  FailedError,
  createStripeClient,
  resolveClientArgs,
  useStripeClient,
  type StripeClient,
} from '@stripe/react-native-core';
import {
  useConfirmPayment,
  useConfirmSetupIntent,
  useCreatePaymentMethod,
  useCreateTokenForCVCUpdate,
  useHandleNextAction,
  useHandleNextActionForSetup,
} from '../src';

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
  confirmPayment: jest.fn(),
  confirmSetupIntent: jest.fn(),
  handleNextAction: jest.fn(),
  handleNextActionForSetup: jest.fn(),
  createPaymentMethod: jest.fn(),
  createTokenForCVCUpdate: jest.fn(),
};

const paymentIntent = { id: 'pi_123', status: 'Succeeded' };
const setupIntent = { id: 'seti_123', status: 'Succeeded' };
const paymentMethod = { id: 'pm_123' };
const cardParams = { paymentMethodType: 'Card' as const };

function client(publishableKey: string): StripeClient {
  return createStripeClient({ publishableKey });
}

beforeEach(() => {
  contextClient.mockReset();
  contextClient.mockReturnValue(null);
  Object.values(native).forEach((method) => method.mockReset());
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

describe('headless payment hooks', () => {
  it('confirms with the client from context when no client is passed', async () => {
    native.confirmPayment.mockResolvedValue({ paymentIntent });
    const stripe = client('pk_context');
    contextClient.mockReturnValue(stripe);
    const { result } = renderHook(() => useConfirmPayment());
    expect(result.current.status).toBe('idle');
    expect(result.current.error).toBeNull();
    await act(async () => {
      await expect(result.current.confirmPayment('pi_secret')).resolves.toBe(
        paymentIntent
      );
    });
    expect(native.confirmPayment).toHaveBeenCalledWith(
      'pi_secret',
      null,
      {},
      resolveClientArgs(stripe)
    );
    expect(result.current.status).toBe('idle');
    expect(result.current.error).toBeNull();
  });

  it('uses an empty options object as the provider client', async () => {
    native.confirmPayment.mockResolvedValue({ paymentIntent });
    const stripe = client('pk_empty_options');
    contextClient.mockReturnValue(stripe);
    const { result } = renderHook(() => useConfirmPayment({}));
    await act(async () => {
      await result.current.confirmPayment('pi_secret', cardParams);
    });
    expect(native.confirmPayment).toHaveBeenCalledWith(
      'pi_secret',
      cardParams,
      {},
      resolveClientArgs(stripe)
    );
  });

  it('prefers the client passed to the hook', async () => {
    native.handleNextAction.mockResolvedValue({ paymentIntent });
    const outer = client('pk_outer');
    const inner = client('pk_inner');
    contextClient.mockReturnValue(outer);
    const { result } = renderHook(() => useHandleNextAction({ client: inner }));
    await act(async () => {
      await expect(
        result.current.handleNextAction('pi_secret', 'myapp://stripe-redirect')
      ).resolves.toBe(paymentIntent);
    });
    expect(native.handleNextAction).toHaveBeenCalledWith(
      'pi_secret',
      'myapp://stripe-redirect',
      resolveClientArgs(inner)
    );
  });

  it('keeps the callback stable across a successful call', async () => {
    native.confirmPayment.mockResolvedValue({ paymentIntent });
    const stripe = client('pk_stable');
    const { result, rerender } = renderHook(() =>
      useConfirmPayment({ client: stripe })
    );
    const first = result.current.confirmPayment;
    rerender(undefined);
    expect(result.current.confirmPayment).toBe(first);
    await act(async () => {
      await result.current.confirmPayment('pi_secret');
    });
    expect(result.current.confirmPayment).toBe(first);
    expect(result.current.status).toBe('idle');
  });

  it('reports loading, then the native failure, and rethrows it', async () => {
    let rejectNative: (error: unknown) => void = () => undefined;
    let started: () => void = () => undefined;
    const nativeStarted = new Promise<void>((resolve) => {
      started = resolve;
    });
    native.confirmSetupIntent.mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          rejectNative = reject;
          started();
        })
    );
    const stripe = client('pk_loading');
    const { result } = renderHook(() =>
      useConfirmSetupIntent({ client: stripe })
    );
    const declined = new FailedError('Card declined');
    let caught: unknown;
    act(() => {
      result.current
        .confirmSetupIntent('seti_secret', cardParams)
        .catch((error: unknown) => {
          caught = error;
        });
    });
    await act(async () => {
      await nativeStarted;
    });
    expect(result.current.status).toBe('loading');
    expect(result.current.error).toBeNull();
    await act(async () => {
      rejectNative(declined);
    });
    expect(caught).toBe(declined);
    expect(result.current.status).toBe('error');
    expect(result.current.error).toBe(declined);
  });

  it('returns to idle after a failed call succeeds', async () => {
    const stripe = client('pk_retry');
    native.createPaymentMethod.mockRejectedValueOnce(
      new FailedError('Card declined')
    );
    const { result } = renderHook(() =>
      useCreatePaymentMethod({ client: stripe })
    );
    await act(async () => {
      await result.current
        .createPaymentMethod(cardParams)
        .catch(() => undefined);
    });
    expect(result.current.status).toBe('error');
    expect(result.current.error).toMatchObject({ message: 'Card declined' });

    let resolveNative: (value: unknown) => void = () => undefined;
    let started: () => void = () => undefined;
    const nativeStarted = new Promise<void>((resolve) => {
      started = resolve;
    });
    native.createPaymentMethod.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveNative = resolve;
          started();
        })
    );
    let pending: Promise<unknown> = Promise.resolve();
    act(() => {
      pending = result.current.createPaymentMethod(cardParams);
    });
    await act(async () => {
      await nativeStarted;
    });
    expect(result.current.status).toBe('loading');
    expect(result.current.error).toBeNull();
    await act(async () => {
      resolveNative({ paymentMethod });
      await expect(pending).resolves.toBe(paymentMethod);
    });
    expect(result.current.status).toBe('idle');
    expect(result.current.error).toBeNull();
  });

  it('lets only the latest confirmPayment clear loading', async () => {
    const resolvers: Array<(value: unknown) => void> = [];
    native.confirmPayment.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvers.push(resolve);
        })
    );
    const stripe = client('pk_latest_success');
    const { result } = renderHook(() => useConfirmPayment({ client: stripe }));
    const firstIntent = { id: 'pi_first', status: 'Succeeded' };
    const secondIntent = { id: 'pi_second', status: 'Succeeded' };
    let first: Promise<unknown> = Promise.resolve();
    let second: Promise<unknown> = Promise.resolve();
    act(() => {
      first = result.current.confirmPayment('pi_first_secret');
      second = result.current.confirmPayment('pi_second_secret');
    });
    expect(result.current.status).toBe('loading');
    await act(async () => {
      resolvers[0]?.({ paymentIntent: firstIntent });
      await expect(first).resolves.toBe(firstIntent);
    });
    expect(result.current.status).toBe('loading');
    expect(result.current.error).toBeNull();
    await act(async () => {
      resolvers[1]?.({ paymentIntent: secondIntent });
      await expect(second).resolves.toBe(secondIntent);
    });
    expect(result.current.status).toBe('idle');
    expect(result.current.error).toBeNull();
  });

  it('keeps the latest confirmPayment error after an earlier call succeeds', async () => {
    let resolveFirst: (value: unknown) => void = () => undefined;
    let rejectSecond: (error: unknown) => void = () => undefined;
    native.confirmPayment
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirst = resolve;
          })
      )
      .mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectSecond = reject;
          })
      );
    const stripe = client('pk_latest_error');
    const { result } = renderHook(() => useConfirmPayment({ client: stripe }));
    const firstIntent = { id: 'pi_first', status: 'Succeeded' };
    const secondError = new FailedError('Second declined');
    let first: Promise<unknown> = Promise.resolve();
    act(() => {
      first = result.current.confirmPayment('pi_first_secret');
      result.current.confirmPayment('pi_second_secret').catch(() => undefined);
    });
    await act(async () => {
      rejectSecond(secondError);
    });
    expect(result.current.status).toBe('error');
    expect(result.current.error).toBe(secondError);
    await act(async () => {
      resolveFirst({ paymentIntent: firstIntent });
      await expect(first).resolves.toBe(firstIntent);
    });
    expect(result.current.status).toBe('error');
    expect(result.current.error).toBe(secondError);
  });

  it('ignores an earlier confirmPayment failure after a later call starts', async () => {
    let rejectFirst: (error: unknown) => void = () => undefined;
    let resolveSecond: (value: unknown) => void = () => undefined;
    let secondStarted: () => void = () => undefined;
    const secondNativeStarted = new Promise<void>((resolve) => {
      secondStarted = resolve;
    });
    native.confirmPayment
      .mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectFirst = reject;
          })
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveSecond = resolve;
            secondStarted();
          })
      );
    const stripe = client('pk_stale_failure');
    const { result } = renderHook(() => useConfirmPayment({ client: stripe }));
    const firstError = new FailedError('First declined');
    const secondIntent = { id: 'pi_second', status: 'Succeeded' };
    let second: Promise<unknown> = Promise.resolve();
    act(() => {
      result.current.confirmPayment('pi_first_secret').catch(() => undefined);
      second = result.current.confirmPayment('pi_second_secret');
    });
    await act(async () => {
      await secondNativeStarted;
    });
    expect(result.current.status).toBe('loading');
    expect(result.current.error).toBeNull();
    await act(async () => {
      rejectFirst(firstError);
    });
    expect(result.current.status).toBe('loading');
    expect(result.current.error).toBeNull();
    await act(async () => {
      resolveSecond({ paymentIntent: secondIntent });
      await expect(second).resolves.toBe(secondIntent);
    });
    expect(result.current.status).toBe('idle');
    expect(result.current.error).toBeNull();
  });

  it.each([
    [
      'confirmPayment',
      () => useConfirmPayment(),
      (current: { confirmPayment: (secret: string) => Promise<unknown> }) =>
        current.confirmPayment('pi_secret'),
    ],
    [
      'confirmSetupIntent',
      () => useConfirmSetupIntent(),
      (current: {
        confirmSetupIntent: (
          secret: string,
          params: typeof cardParams
        ) => Promise<unknown>;
      }) => current.confirmSetupIntent('seti_secret', cardParams),
    ],
    [
      'handleNextAction',
      () => useHandleNextAction(),
      (current: { handleNextAction: (secret: string) => Promise<unknown> }) =>
        current.handleNextAction('pi_secret'),
    ],
    [
      'handleNextActionForSetup',
      () => useHandleNextActionForSetup(),
      (current: {
        handleNextActionForSetup: (secret: string) => Promise<unknown>;
      }) => current.handleNextActionForSetup('seti_secret'),
    ],
    [
      'createPaymentMethod',
      () => useCreatePaymentMethod(),
      (current: {
        createPaymentMethod: (params: typeof cardParams) => Promise<unknown>;
      }) => current.createPaymentMethod(cardParams),
    ],
    [
      'createTokenForCVCUpdate',
      () => useCreateTokenForCVCUpdate(),
      (current: {
        createTokenForCVCUpdate: (cvc: string) => Promise<unknown>;
      }) => current.createTokenForCVCUpdate('123'),
    ],
  ] as const)(
    '%s throws FailedError when no client is available',
    async (method, useHook, call) => {
      const { result } = renderHook(() =>
        (
          useHook as () => {
            status: 'idle' | 'loading' | 'error';
            error: Error | null;
          }
        )()
      );
      let caught: unknown;
      await act(async () => {
        try {
          await call(result.current as never);
        } catch (error) {
          caught = error;
        }
      });
      expect(caught).toBeInstanceOf(FailedError);
      expect((caught as FailedError).message).toBe(
        `${method} requires a StripeClient. Pass { client } or mount StripeClientProvider.`
      );
      expect(result.current.status).toBe('error');
      expect(result.current.error).toBe(caught);
      expect(TurboModuleRegistry.getEnforcing).not.toHaveBeenCalled();
    }
  );

  it('returns the setup intent, next action, and CVC token from the bound calls', async () => {
    const stripe = client('pk_bound');
    native.confirmSetupIntent.mockResolvedValue({ setupIntent });
    native.handleNextActionForSetup.mockResolvedValue({ setupIntent });
    native.createTokenForCVCUpdate.mockResolvedValue({ tokenId: 'tok_cvc' });

    const { result } = renderHook(() => ({
      setup: useConfirmSetupIntent({ client: stripe }),
      next: useHandleNextActionForSetup({ client: stripe }),
      cvc: useCreateTokenForCVCUpdate({ client: stripe }),
    }));

    await act(async () => {
      await expect(
        result.current.setup.confirmSetupIntent('seti_secret', cardParams)
      ).resolves.toBe(setupIntent);
      await expect(
        result.current.next.handleNextActionForSetup('seti_secret')
      ).resolves.toBe(setupIntent);
      await expect(
        result.current.cvc.createTokenForCVCUpdate('123')
      ).resolves.toBe('tok_cvc');
    });
    expect(native.confirmSetupIntent).toHaveBeenCalledWith(
      'seti_secret',
      cardParams,
      {},
      resolveClientArgs(stripe)
    );
    expect(native.handleNextActionForSetup).toHaveBeenCalledWith(
      'seti_secret',
      null,
      resolveClientArgs(stripe)
    );
    expect(native.createTokenForCVCUpdate).toHaveBeenCalledWith(
      '123',
      resolveClientArgs(stripe)
    );
  });
});
