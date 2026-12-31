import { TurboModuleRegistry } from 'react-native';
import { act, renderHook } from '@testing-library/react-native';
import {
  FailedError,
  createStripeClient,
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
import * as headless from '../src/headless';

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
const alreadyInProgress = new FailedError(
  'A payment confirmation is already in progress.'
);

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
      {
        publishableKey: 'pk_context',
      }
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
      { publishableKey: 'pk_empty_options' }
    );
  });

  it('prefers the client passed to the hook', async () => {
    native.handleNextAction.mockResolvedValue({ paymentIntent });
    const outer = client('pk_outer');
    const inner = client('pk_inner');
    contextClient.mockReturnValue(outer);
    const handleNextAction = jest.spyOn(headless, 'handleNextAction');
    const { result } = renderHook(() => useHandleNextAction({ client: inner }));
    await act(async () => {
      await expect(
        result.current.handleNextAction('pi_secret', 'myapp://stripe-redirect')
      ).resolves.toBe(paymentIntent);
    });
    expect(handleNextAction).toHaveBeenCalledWith(
      inner,
      'pi_secret',
      'myapp://stripe-redirect'
    );
    expect(native.handleNextAction).toHaveBeenCalledWith(
      'pi_secret',
      'myapp://stripe-redirect',
      { publishableKey: 'pk_inner' }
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

  it('keeps loading while a second confirm fails because one is already open', async () => {
    let resolveFirst: (value: unknown) => void = () => undefined;
    let started: () => void = () => undefined;
    const nativeStarted = new Promise<void>((resolve) => {
      started = resolve;
    });
    native.confirmPayment
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirst = resolve;
            started();
          })
      )
      .mockRejectedValueOnce(alreadyInProgress);
    const stripe = client('pk_second_confirm');
    const { result } = renderHook(() => useConfirmPayment({ client: stripe }));
    const firstIntent = { id: 'pi_first', status: 'Succeeded' };
    let first: Promise<unknown> = Promise.resolve();
    act(() => {
      first = result.current.confirmPayment('pi_first_secret');
    });
    await act(async () => {
      await nativeStarted;
    });
    expect(result.current.status).toBe('loading');
    expect(result.current.error).toBeNull();

    let secondCaught: unknown;
    await act(async () => {
      try {
        await result.current.confirmPayment('pi_second_secret');
      } catch (error) {
        secondCaught = error;
      }
    });
    expect(secondCaught).toBe(alreadyInProgress);
    expect(result.current.status).toBe('loading');
    expect(result.current.error).toBeNull();

    await act(async () => {
      resolveFirst({ paymentIntent: firstIntent });
      await expect(first).resolves.toBe(firstIntent);
    });
    expect(result.current.status).toBe('idle');
    expect(result.current.error).toBeNull();
  });

  it('reports the open confirm failure after a second confirm already failed', async () => {
    let rejectFirst: (error: unknown) => void = () => undefined;
    let started: () => void = () => undefined;
    const nativeStarted = new Promise<void>((resolve) => {
      started = resolve;
    });
    native.confirmPayment
      .mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectFirst = reject;
            started();
          })
      )
      .mockRejectedValueOnce(alreadyInProgress);
    const stripe = client('pk_second_confirm_fail');
    const { result } = renderHook(() => useConfirmPayment({ client: stripe }));
    const declined = new FailedError('Card declined');
    act(() => {
      result.current.confirmPayment('pi_first_secret').catch(() => undefined);
    });
    await act(async () => {
      await nativeStarted;
    });
    await act(async () => {
      await result.current
        .confirmPayment('pi_second_secret')
        .catch(() => undefined);
    });
    expect(result.current.status).toBe('loading');
    expect(result.current.error).toBeNull();
    await act(async () => {
      rejectFirst(declined);
    });
    expect(result.current.status).toBe('error');
    expect(result.current.error).toBe(declined);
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
      expect(native.confirmPayment).not.toHaveBeenCalled();
      expect(native.confirmSetupIntent).not.toHaveBeenCalled();
      expect(native.handleNextAction).not.toHaveBeenCalled();
      expect(native.handleNextActionForSetup).not.toHaveBeenCalled();
      expect(native.createPaymentMethod).not.toHaveBeenCalled();
      expect(native.createTokenForCVCUpdate).not.toHaveBeenCalled();
    }
  );

  it('keeps loading when the client changes during a call', async () => {
    let resolveNative: (value: unknown) => void = () => undefined;
    let started: () => void = () => undefined;
    const nativeStarted = new Promise<void>((resolve) => {
      started = resolve;
    });
    native.confirmPayment.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveNative = resolve;
          started();
        })
    );
    const firstClient = client('pk_during_first');
    const secondClient = client('pk_during_second');
    const confirmPayment = jest.spyOn(headless, 'confirmPayment');
    const { result, rerender } = renderHook(
      ({ stripe }: { stripe: StripeClient }) =>
        useConfirmPayment({ client: stripe }),
      { initialProps: { stripe: firstClient } }
    );
    let pending: Promise<unknown> = Promise.resolve();
    act(() => {
      pending = result.current.confirmPayment('pi_secret');
    });
    await act(async () => {
      await nativeStarted;
    });
    expect(result.current.status).toBe('loading');
    expect(result.current.error).toBeNull();

    rerender({ stripe: secondClient });
    expect(result.current.status).toBe('loading');
    expect(result.current.error).toBeNull();

    await act(async () => {
      resolveNative({ paymentIntent });
      await expect(pending).resolves.toBe(paymentIntent);
    });
    expect(result.current.status).toBe('idle');
    expect(result.current.error).toBeNull();

    native.confirmPayment.mockResolvedValue({ paymentIntent });
    await act(async () => {
      await expect(result.current.confirmPayment('pi_secret')).resolves.toBe(
        paymentIntent
      );
    });
    expect(native.confirmPayment).toHaveBeenCalledTimes(2);
    expect(confirmPayment).toHaveBeenLastCalledWith(secondClient, 'pi_secret');
  });

  it('keeps loading when a later call has no client', async () => {
    let resolveNative: (value: unknown) => void = () => undefined;
    let started: () => void = () => undefined;
    const nativeStarted = new Promise<void>((resolve) => {
      started = resolve;
    });
    native.confirmPayment.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveNative = resolve;
          started();
        })
    );
    const stripe = client('pk_missing_during');
    const { result, rerender } = renderHook(
      ({ stripe: next }: { stripe: StripeClient | null }) =>
        useConfirmPayment(next ? { client: next } : undefined),
      { initialProps: { stripe } }
    );
    let pending: Promise<unknown> = Promise.resolve();
    act(() => {
      pending = result.current.confirmPayment('pi_secret');
    });
    await act(async () => {
      await nativeStarted;
    });
    expect(result.current.status).toBe('loading');
    expect(result.current.error).toBeNull();

    rerender({ stripe: null });
    let caught: unknown;
    await act(async () => {
      try {
        await result.current.confirmPayment('pi_secret');
      } catch (error) {
        caught = error;
      }
    });
    expect(caught).toBeInstanceOf(FailedError);
    expect((caught as FailedError).message).toBe(
      'confirmPayment requires a StripeClient. Pass { client } or mount StripeClientProvider.'
    );
    expect(result.current.status).toBe('loading');
    expect(result.current.error).toBeNull();
    expect(native.confirmPayment).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveNative({ paymentIntent });
      await expect(pending).resolves.toBe(paymentIntent);
    });
    expect(result.current.status).toBe('idle');
    expect(result.current.error).toBeNull();
  });

  it('still settles the promise after unmount during a call', async () => {
    let resolveNative: (value: unknown) => void = () => undefined;
    let started: () => void = () => undefined;
    const nativeStarted = new Promise<void>((resolve) => {
      started = resolve;
    });
    native.confirmPayment.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveNative = resolve;
          started();
        })
    );
    const stripe = client('pk_unmount');
    const { result, unmount } = renderHook(() =>
      useConfirmPayment({ client: stripe })
    );
    let pending: Promise<unknown> = Promise.resolve();
    act(() => {
      pending = result.current.confirmPayment('pi_secret');
    });
    await act(async () => {
      await nativeStarted;
    });
    expect(result.current.status).toBe('loading');
    unmount();
    await act(async () => {
      resolveNative({ paymentIntent });
      await expect(pending).resolves.toBe(paymentIntent);
    });
    expect(native.confirmPayment).toHaveBeenCalledTimes(1);
  });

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
      { publishableKey: 'pk_bound' }
    );
    expect(native.handleNextActionForSetup).toHaveBeenCalledWith(
      'seti_secret',
      null,
      { publishableKey: 'pk_bound' }
    );
    expect(native.createTokenForCVCUpdate).toHaveBeenCalledWith('123', {
      publishableKey: 'pk_bound',
    });
  });

  it('creates a payment method on the client passed to the hook', async () => {
    native.createPaymentMethod.mockResolvedValue({ paymentMethod });
    const stripe = client('pk_create_hook');
    const { result } = renderHook(() =>
      useCreatePaymentMethod({ client: stripe })
    );
    await act(async () => {
      await expect(
        result.current.createPaymentMethod(cardParams)
      ).resolves.toBe(paymentMethod);
    });
    expect(native.createPaymentMethod).toHaveBeenCalledWith(
      cardParams,
      {},
      {
        publishableKey: 'pk_create_hook',
      }
    );
  });
});
