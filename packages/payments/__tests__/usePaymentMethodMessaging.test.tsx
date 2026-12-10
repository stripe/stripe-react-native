import { act, renderHook, waitFor } from '@testing-library/react-native';
import {
  createStripeClient,
  useStripeClient,
  type StripeClient,
} from '@stripe/react-native-core';
import { usePaymentMethodMessaging } from '../src';
import * as paymentMethodMessaging from '../src/paymentMethodMessaging';
import type { PaymentMethodMessagingController } from '../src';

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

function client(publishableKey: string): StripeClient {
  return createStripeClient({ publishableKey });
}

beforeEach(() => {
  contextClient.mockReset();
  contextClient.mockReturnValue(null);
});

describe('usePaymentMethodMessaging', () => {
  it('reloads when the configuration key changes and keeps a stable result', async () => {
    const stripe = client('pk_messaging');
    const create = jest.spyOn(
      paymentMethodMessaging,
      'createPaymentMethodMessaging'
    );
    const getConfiguration = jest.fn(async () => ({
      amount: 1000,
      currency: 'usd',
    }));
    const { result, rerender } = renderHook(
      (props: {
        configurationKey: number;
        getConfiguration: () => Promise<{ amount: number; currency: string }>;
      }) =>
        usePaymentMethodMessaging({
          client: stripe,
          configurationKey: props.configurationKey,
          getConfiguration: props.getConfiguration,
        }),
      {
        initialProps: {
          configurationKey: 1000,
          getConfiguration,
        },
      }
    );
    await waitFor(() => expect(result.current.controller).not.toBeNull());
    expect(getConfiguration).toHaveBeenCalledTimes(1);
    const settled = result.current;
    const replacement = jest.fn(async () => ({
      amount: 1000,
      currency: 'usd',
    }));
    rerender({ configurationKey: 1000, getConfiguration: replacement });
    await act(async () => {
      await Promise.resolve();
    });
    expect(replacement).not.toHaveBeenCalled();
    expect(getConfiguration).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledTimes(1);
    expect(result.current).toBe(settled);

    const next = jest.fn(async () => ({ amount: 2500, currency: 'usd' }));
    rerender({ configurationKey: 2500, getConfiguration: next });
    await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
    expect(next).toHaveBeenCalled();
    expect(create.mock.calls[1]?.[1]).toMatchObject({
      amount: 2500,
      currency: 'usd',
    });
    expect(result.current.controller).not.toBe(settled.controller);
    create.mockRestore();
  });

  it('records every render across ready, disabled, enabled, and a client swap', async () => {
    const stripe = client('pk_render_a');
    const next = client('pk_render_b');
    const create = jest.spyOn(
      paymentMethodMessaging,
      'createPaymentMethodMessaging'
    );
    const frames: Array<{
      status: string;
      stripe: StripeClient;
      controller: PaymentMethodMessagingController | null;
      live: boolean;
    }> = [];
    const { result, rerender } = renderHook(
      (props: { enabled: boolean; stripe: StripeClient }) => {
        const messaging = usePaymentMethodMessaging({
          client: props.stripe,
          enabled: props.enabled,
          getConfiguration: async () => ({
            amount: 1000,
            currency: 'usd',
          }),
        });
        frames.push({
          status: messaging.status,
          stripe: props.stripe,
          controller: messaging.controller,
          live:
            messaging.controller != null &&
            messaging.controller.status !== 'destroyed',
        });
        return messaging;
      },
      { initialProps: { enabled: true, stripe } }
    );
    await waitFor(() => expect(result.current.controller).not.toBeNull());
    act(() => {
      paymentMethodMessaging
        .messagingBinding(result.current.controller)
        ?.applyNativeResult({ status: 'loaded' });
    });
    expect(result.current.status).toBe('loaded');
    const reload = result.current.reload;
    rerender({ enabled: false, stripe });
    expect(result.current.status).toBe('idle');
    expect(result.current.controller).toBeNull();
    rerender({ enabled: true, stripe });
    expect(result.current.status).not.toBe('loaded');
    await waitFor(() => expect(result.current.controller).not.toBeNull());
    act(() => {
      paymentMethodMessaging
        .messagingBinding(result.current.controller)
        ?.applyNativeResult({ status: 'loaded' });
    });
    expect(result.current.status).toBe('loaded');
    const beforeSwap = frames.length;
    rerender({ enabled: true, stripe: next });
    expect(frames[beforeSwap]?.status).not.toBe('loaded');
    await waitFor(() => expect(result.current.controller).not.toBeNull());
    act(() => {
      paymentMethodMessaging
        .messagingBinding(result.current.controller)
        ?.applyNativeResult({ status: 'loaded' });
    });
    expect(result.current.status).toBe('loaded');
    expect(result.current.reload).toBe(reload);
    expect(create.mock.calls.map((call) => call[0])).toEqual([
      stripe,
      stripe,
      next,
    ]);
    create.mockRestore();
    let owner: {
      stripe: StripeClient;
      controller: PaymentMethodMessagingController;
    } | null = null;
    for (const frame of frames) {
      if (frame.status !== 'loaded' && frame.status !== 'ready') {
        continue;
      }
      expect(frame.live).toBe(true);
      if (owner != null && owner.stripe !== frame.stripe) {
        expect(frame.controller).not.toBe(owner.controller);
      }
      owner = {
        stripe: frame.stripe,
        controller: frame.controller!,
      };
    }
  });

  it('creates the element for a configuration that changes while the first load is pending', async () => {
    const stripe = client('pk_pending_amount');
    const create = jest.spyOn(
      paymentMethodMessaging,
      'createPaymentMethodMessaging'
    );
    create.mockClear();
    let resolveFirst: (value: {
      amount: number;
      currency: string;
    }) => void = () => undefined;
    const first = jest.fn(
      () =>
        new Promise<{ amount: number; currency: string }>((resolve) => {
          resolveFirst = resolve;
        })
    );
    const second = jest.fn(async () => ({ amount: 2500, currency: 'usd' }));
    const { result, rerender } = renderHook(
      (props: {
        configurationKey: string;
        getConfiguration: () => Promise<{ amount: number; currency: string }>;
      }) =>
        usePaymentMethodMessaging({
          client: stripe,
          configurationKey: props.configurationKey,
          getConfiguration: props.getConfiguration,
        }),
      {
        initialProps: {
          configurationKey: 'first',
          getConfiguration: first,
        },
      }
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(first).toHaveBeenCalledTimes(1);
    rerender({ configurationKey: 'first', getConfiguration: second });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(second).not.toHaveBeenCalled();
    rerender({ configurationKey: 'second', getConfiguration: second });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(second).toHaveBeenCalled();
    await act(async () => {
      resolveFirst({ amount: 1000, currency: 'usd' });
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    await waitFor(() => expect(result.current.controller).not.toBeNull());
    const amounts = create.mock.calls.map((call) => call[1].amount);
    expect(amounts).toContain(2500);
    expect(amounts).not.toContain(1000);
    expect(
      paymentMethodMessaging.messagingBinding(result.current)?.options
    ).toEqual({
      amount: 2500,
      currency: 'usd',
    });
    create.mockRestore();
  });

  it('reports an error when a configuration refresh throws before the first load finishes', async () => {
    const stripe = client('pk_pending_throw');
    const create = jest.spyOn(
      paymentMethodMessaging,
      'createPaymentMethodMessaging'
    );
    create.mockClear();
    let resolveFirst: (value: {
      amount: number;
      currency: string;
    }) => void = () => undefined;
    const first = () =>
      new Promise<{ amount: number; currency: string }>((resolve) => {
        resolveFirst = resolve;
      });
    const { result, rerender } = renderHook(
      (props: { mode: 'hold' | 'throw' }) =>
        usePaymentMethodMessaging({
          client: stripe,
          configurationKey: props.mode,
          getConfiguration:
            props.mode === 'throw'
              ? async () => {
                  throw new Error('refresh failed');
                }
              : first,
        }),
      { initialProps: { mode: 'hold' as const } }
    );
    await act(async () => {
      await Promise.resolve();
    });
    rerender({ mode: 'throw' });
    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(result.current.error?.message).toBe('refresh failed');
    expect(result.current.controller).toBeNull();
    expect(create).not.toHaveBeenCalled();
    await act(async () => {
      resolveFirst({ amount: 1000, currency: 'usd' });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.status).toBe('error');
    expect(result.current.error?.message).toBe('refresh failed');
    expect(create).not.toHaveBeenCalled();
    create.mockRestore();
  });

  it('creates the element for a resolved configuration after the first load throws', async () => {
    const stripe = client('pk_throw_then_config');
    const create = jest.spyOn(
      paymentMethodMessaging,
      'createPaymentMethodMessaging'
    );
    create.mockClear();
    const { result, rerender } = renderHook(
      (props: { phase: 'throw' | 'ready' }) =>
        usePaymentMethodMessaging({
          client: stripe,
          configurationKey: props.phase,
          getConfiguration: async () => {
            if (props.phase === 'throw') {
              throw new Error('first failed');
            }
            return { amount: 3200, currency: 'usd' };
          },
        }),
      { initialProps: { phase: 'throw' as const } }
    );
    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(result.current.error?.message).toBe('first failed');
    expect(result.current.controller).toBeNull();
    expect(create).not.toHaveBeenCalled();

    rerender({ phase: 'ready' });
    await waitFor(() => expect(result.current.controller).not.toBeNull());
    expect(create.mock.calls.map((call) => call[1])).toEqual([
      { amount: 3200, currency: 'usd' },
    ]);
    expect(
      paymentMethodMessaging.messagingBinding(result.current)?.options
    ).toEqual({
      amount: 3200,
      currency: 'usd',
    });
    create.mockRestore();
  });

  it('replaces the stored error when a later configuration refresh throws', async () => {
    const stripe = client('pk_second_throw');
    const create = jest.spyOn(
      paymentMethodMessaging,
      'createPaymentMethodMessaging'
    );
    create.mockClear();
    let resolveHold: (value: {
      amount: number;
      currency: string;
    }) => void = () => undefined;
    const hold = () =>
      new Promise<{ amount: number; currency: string }>((resolve) => {
        resolveHold = resolve;
      });
    const { result, rerender } = renderHook(
      (props: { mode: 'hold' | 'first' | 'second' }) =>
        usePaymentMethodMessaging({
          client: stripe,
          configurationKey: props.mode,
          getConfiguration:
            props.mode === 'hold'
              ? hold
              : async () => {
                  throw new Error(
                    props.mode === 'first' ? 'first failed' : 'second failed'
                  );
                },
        }),
      { initialProps: { mode: 'hold' as const } }
    );
    await act(async () => {
      await Promise.resolve();
    });
    rerender({ mode: 'first' });
    await waitFor(() =>
      expect(result.current.error?.message).toBe('first failed')
    );
    expect(result.current.status).toBe('error');
    expect(result.current.controller).toBeNull();

    rerender({ mode: 'second' });
    await waitFor(() =>
      expect(result.current.error?.message).toBe('second failed')
    );
    expect(result.current.status).toBe('error');
    expect(result.current.controller).toBeNull();
    await act(async () => {
      resolveHold({ amount: 1000, currency: 'usd' });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.error?.message).toBe('second failed');
    expect(result.current.controller).toBeNull();
    expect(create).not.toHaveBeenCalled();
    create.mockRestore();
  });

  it('creates the element for the same configuration after a thrown refresh', async () => {
    const stripe = client('pk_throw_same_amount');
    const create = jest.spyOn(
      paymentMethodMessaging,
      'createPaymentMethodMessaging'
    );
    create.mockClear();
    const { result, rerender } = renderHook(
      (props: { phase: 'ready' | 'throw' }) =>
        usePaymentMethodMessaging({
          client: stripe,
          configurationKey: props.phase,
          getConfiguration: async () => {
            if (props.phase === 'throw') {
              throw new Error('refresh failed');
            }
            return { amount: 1800, currency: 'usd' };
          },
        }),
      { initialProps: { phase: 'ready' as const } }
    );
    await waitFor(() => expect(result.current.controller).not.toBeNull());
    expect(create.mock.calls.map((call) => call[1])).toEqual([
      { amount: 1800, currency: 'usd' },
    ]);

    rerender({ phase: 'throw' });
    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(result.current.error?.message).toBe('refresh failed');
    expect(result.current.controller).toBeNull();

    rerender({ phase: 'ready' });
    await waitFor(() => expect(result.current.controller).not.toBeNull());
    expect(result.current.error).toBeNull();
    expect(create.mock.calls.map((call) => call[1])).toEqual([
      { amount: 1800, currency: 'usd' },
      { amount: 1800, currency: 'usd' },
    ]);
    expect(
      paymentMethodMessaging.messagingBinding(result.current)?.options
    ).toEqual({
      amount: 1800,
      currency: 'usd',
    });
    create.mockRestore();
  });

  it('creates an adopted configuration after the in-flight load throws without looping', async () => {
    const stripe = client('pk_adopted_throw');
    const create = jest.spyOn(
      paymentMethodMessaging,
      'createPaymentMethodMessaging'
    );
    create.mockClear();
    let rejectFirst: (error: Error) => void = () => undefined;
    const first = jest.fn(
      () =>
        new Promise<{ amount: number; currency: string }>(
          (_resolve, reject) => {
            rejectFirst = reject;
          }
        )
    );
    let phase: 'adopt' | 'throw' = 'adopt';
    const later = jest.fn(async () => {
      if (phase === 'throw') {
        throw new Error('in-flight failed');
      }
      return { amount: 2500, currency: 'usd' };
    });
    const ready = jest.fn(async () => ({ amount: 2500, currency: 'usd' }));
    const { result, rerender } = renderHook(
      (props: {
        configurationKey: string;
        getConfiguration: () => Promise<{ amount: number; currency: string }>;
      }) =>
        usePaymentMethodMessaging({
          client: stripe,
          configurationKey: props.configurationKey,
          getConfiguration: props.getConfiguration,
        }),
      {
        initialProps: {
          configurationKey: 'first',
          getConfiguration: first,
        },
      }
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(first).toHaveBeenCalledTimes(1);

    rerender({ configurationKey: 'first', getConfiguration: later });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(later).not.toHaveBeenCalled();

    rerender({ configurationKey: 'later', getConfiguration: later });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(later).toHaveBeenCalledTimes(1);
    expect(create).not.toHaveBeenCalled();

    phase = 'throw';
    await act(async () => {
      rejectFirst(new Error('in-flight failed'));
    });
    await waitFor(() => expect(later).toHaveBeenCalledTimes(2));
    expect(result.current.status).toBe('error');
    expect(result.current.error?.message).toBe('in-flight failed');
    expect(result.current.controller).toBeNull();
    expect(create).not.toHaveBeenCalled();
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(later).toHaveBeenCalledTimes(2);

    rerender({ configurationKey: 'ready', getConfiguration: ready });
    await waitFor(() => expect(result.current.controller).not.toBeNull());
    expect(result.current.error).toBeNull();
    expect(create.mock.calls.map((call) => call[1])).toEqual([
      { amount: 2500, currency: 'usd' },
    ]);
    expect(
      paymentMethodMessaging.messagingBinding(result.current)?.options
    ).toEqual({
      amount: 2500,
      currency: 'usd',
    });
    expect(later).toHaveBeenCalledTimes(2);
    create.mockRestore();
  });

  it('drops a configuration error that arrives after unmount', async () => {
    const stripe = client('pk_unmount_config');
    let rejectConfig: (error: Error) => void = () => undefined;
    const pending = jest.fn(
      () =>
        new Promise<{ amount: number; currency: string }>(
          (_resolve, reject) => {
            rejectConfig = reject;
          }
        )
    );
    const create = jest.spyOn(
      paymentMethodMessaging,
      'createPaymentMethodMessaging'
    );
    const { result, rerender, unmount } = renderHook(
      (props: {
        configurationKey: string;
        getConfiguration: () => Promise<{ amount: number; currency: string }>;
      }) =>
        usePaymentMethodMessaging({
          client: stripe,
          configurationKey: props.configurationKey,
          getConfiguration: props.getConfiguration,
        }),
      {
        initialProps: {
          configurationKey: 'ready',
          getConfiguration: async () => ({ amount: 1000, currency: 'usd' }),
        },
      }
    );
    await waitFor(() => expect(result.current.controller).not.toBeNull());
    const created = create.mock.calls.length;
    rerender({ configurationKey: 'pending', getConfiguration: pending });
    expect(pending).toHaveBeenCalledTimes(1);
    const seen = result.current;
    unmount();
    await act(async () => {
      rejectConfig(new Error('after unmount'));
      await Promise.resolve();
    });
    expect(pending).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledTimes(created);
    expect(result.current).toBe(seen);
    expect(result.current.status).not.toBe('error');
    expect(result.current.error).toBeNull();
    create.mockRestore();
  });

  it('warns when getConfiguration changes without configurationKey and does not reload for the same key', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const stripe = client('pk_config_key_warn');
    const create = jest.spyOn(
      paymentMethodMessaging,
      'createPaymentMethodMessaging'
    );
    const first = jest.fn(async () => ({ amount: 1000, currency: 'usd' }));
    const { result, rerender } = renderHook(
      (props: {
        configurationKey?: string;
        getConfiguration: () => Promise<{ amount: number; currency: string }>;
      }) =>
        usePaymentMethodMessaging({
          client: stripe,
          configurationKey: props.configurationKey,
          getConfiguration: props.getConfiguration,
        }),
      { initialProps: { getConfiguration: first } }
    );
    try {
      await waitFor(() => expect(result.current.controller).not.toBeNull());
      expect(warn).not.toHaveBeenCalled();
      expect(first).toHaveBeenCalledTimes(1);
      expect(create.mock.calls.map((call) => call[1])).toEqual([
        { amount: 1000, currency: 'usd' },
      ]);

      const changed = jest.fn(async () => ({ amount: 2500, currency: 'usd' }));
      rerender({ getConfiguration: changed });
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith(
        '[@stripe/react-native-payments] usePaymentMethodMessaging received a new getConfiguration without configurationKey. Without configurationKey, the first configuration stays.'
      );
      expect(changed).not.toHaveBeenCalled();
      expect(create).toHaveBeenCalledTimes(1);
      expect(
        paymentMethodMessaging.messagingBinding(result.current)?.options
      ).toEqual({
        amount: 1000,
        currency: 'usd',
      });

      const changedAgain = jest.fn(async () => ({
        amount: 3000,
        currency: 'eur',
      }));
      rerender({ getConfiguration: changedAgain });
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith(
        '[@stripe/react-native-payments] usePaymentMethodMessaging received a new getConfiguration without configurationKey. Without configurationKey, the first configuration stays.'
      );
      expect(changedAgain).not.toHaveBeenCalled();
      expect(create).toHaveBeenCalledTimes(1);
      expect(
        paymentMethodMessaging.messagingBinding(result.current)?.options
      ).toEqual({
        amount: 1000,
        currency: 'usd',
      });

      const keyed = jest.fn(async () => ({ amount: 1800, currency: 'usd' }));
      rerender({ configurationKey: 'price', getConfiguration: keyed });
      await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
      expect(warn).toHaveBeenCalledTimes(1);
      expect(create.mock.calls.map((call) => call[1])).toEqual([
        { amount: 1000, currency: 'usd' },
        { amount: 1800, currency: 'usd' },
      ]);

      const sameKey = jest.fn(async () => ({ amount: 9999, currency: 'usd' }));
      rerender({ configurationKey: 'price', getConfiguration: sameKey });
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(sameKey).not.toHaveBeenCalled();
      expect(create).toHaveBeenCalledTimes(2);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(
        paymentMethodMessaging.messagingBinding(result.current)?.options
      ).toEqual({
        amount: 1800,
        currency: 'usd',
      });

      const freshFirst = jest.fn(async () => ({
        amount: 4000,
        currency: 'usd',
      }));
      const fresh = renderHook(
        (props: {
          getConfiguration: () => Promise<{ amount: number; currency: string }>;
        }) =>
          usePaymentMethodMessaging({
            client: stripe,
            getConfiguration: props.getConfiguration,
          }),
        { initialProps: { getConfiguration: freshFirst } }
      );
      await waitFor(() =>
        expect(fresh.result.current.controller).not.toBeNull()
      );
      expect(warn).toHaveBeenCalledTimes(1);
      expect(freshFirst).toHaveBeenCalledTimes(1);
      const freshChanged = jest.fn(async () => ({
        amount: 4100,
        currency: 'usd',
      }));
      const createsBeforeFreshChange = create.mock.calls.length;
      fresh.rerender({ getConfiguration: freshChanged });
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(warn).toHaveBeenCalledTimes(2);
      expect(warn).toHaveBeenNthCalledWith(
        2,
        '[@stripe/react-native-payments] usePaymentMethodMessaging received a new getConfiguration without configurationKey. Without configurationKey, the first configuration stays.'
      );
      expect(freshChanged).not.toHaveBeenCalled();
      expect(create).toHaveBeenCalledTimes(createsBeforeFreshChange);
      expect(
        paymentMethodMessaging.messagingBinding(fresh.result.current)?.options
      ).toEqual({
        amount: 4000,
        currency: 'usd',
      });
    } finally {
      warn.mockRestore();
      create.mockRestore();
    }
  });

  it('does not warn outside development when getConfiguration changes without configurationKey', async () => {
    const globals = global as { __DEV__?: boolean };
    const dev = globals.__DEV__;
    globals.__DEV__ = false;
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const stripe = client('pk_config_key_prod');
    const create = jest.spyOn(
      paymentMethodMessaging,
      'createPaymentMethodMessaging'
    );
    const first = jest.fn(async () => ({ amount: 1000, currency: 'usd' }));
    const { result, rerender } = renderHook(
      (props: {
        getConfiguration: () => Promise<{ amount: number; currency: string }>;
      }) =>
        usePaymentMethodMessaging({
          client: stripe,
          getConfiguration: props.getConfiguration,
        }),
      { initialProps: { getConfiguration: first } }
    );
    try {
      await waitFor(() => expect(result.current.controller).not.toBeNull());
      const changed = jest.fn(async () => ({ amount: 2500, currency: 'usd' }));
      rerender({ getConfiguration: changed });
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(warn).not.toHaveBeenCalled();
      expect(changed).not.toHaveBeenCalled();
      expect(first).toHaveBeenCalledTimes(1);
      expect(create.mock.calls.map((call) => call[1])).toEqual([
        { amount: 1000, currency: 'usd' },
      ]);
      expect(
        paymentMethodMessaging.messagingBinding(result.current)?.options
      ).toEqual({
        amount: 1000,
        currency: 'usd',
      });
    } finally {
      globals.__DEV__ = dev;
      warn.mockRestore();
      create.mockRestore();
    }
  });
});
