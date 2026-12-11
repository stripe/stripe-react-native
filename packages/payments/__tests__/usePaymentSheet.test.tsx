import { DeviceEventEmitter, TurboModuleRegistry } from 'react-native';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import {
  FailedError,
  StripeError,
  createStripeClient,
  resolveClientArgs,
  useStripeClient,
  type StripeClient,
} from '@stripe/react-native-core';
import { useFlowController, usePaymentSheet } from '../src';
import { createFlowController } from '../src/paymentSheet';
import type {
  CreatePaymentSheetOptions,
  FlowController,
  PaymentOptionDisplayData,
} from '../src';

jest.mock('../src/paymentSheet', () => {
  const actual = jest.requireActual('../src/paymentSheet');
  return {
    ...actual,
    createFlowController: jest.fn(actual.createFlowController),
  };
});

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

function flowConfiguration(
  onConfirm?: NonNullable<CreatePaymentSheetOptions['intent']>['onConfirm']
): CreatePaymentSheetOptions {
  return {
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
  };
}

function nextMacrotask(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function initSurface(index: number): string | undefined {
  return (
    native.initPaymentSheet.mock.calls[index]?.[0] as {
      confirmSurfaceId?: string;
    }
  ).confirmSurfaceId;
}

function flowPatch() {
  return {
    mode: {
      type: 'payment' as const,
      amount: 250,
      currencyCode: 'usd' as const,
      captureMethod: 'Automatic' as const,
    },
  };
}

const notConfigured = {
  error: {
    code: 'Failed',
    message:
      'FlowController is not configured, or has a configuration update in flight.',
  },
};

async function renderSelectedFlow(publishableKey: string) {
  const stripe = client(publishableKey);
  native.initPaymentSheet.mockResolvedValueOnce({
    paymentOption: { label: 'Card', image: 'img' },
  });
  const hook = renderHook(() =>
    useFlowController({
      client: stripe,
      getConfiguration: async () => flowConfiguration(),
    })
  );
  await act(async () => {
    await Promise.resolve();
  });
  expect(hook.result.current.status).toBe('selected');
  expect(hook.result.current.paymentOption).toEqual({
    label: 'Card',
    image: 'img',
  });
  return hook.result;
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

  it('renders loading once before the sheet is ready', async () => {
    const stripe = client('pk_render_count');
    const frames: string[] = [];
    const { result } = renderHook(() => {
      const sheet = usePaymentSheet({
        client: stripe,
        getConfiguration: async () => ready,
      });
      frames.push(sheet.status);
      return sheet;
    });
    expect(frames).toEqual(['loading']);
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    expect(frames).toEqual(['loading', 'ready']);
  });

  it('renders idle once while the sheet is disabled', () => {
    const frames: string[] = [];
    const { result } = renderHook(() => {
      const sheet = usePaymentSheet({
        enabled: false,
        getConfiguration: async () => ready,
      });
      frames.push(sheet.status);
      return sheet;
    });
    expect(result.current.status).toBe('idle');
    expect(frames).toEqual(['idle']);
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
    expect(missing.result.current.error).toBeInstanceOf(StripeError);
    expect(missing.result.current.error).not.toBeInstanceOf(TypeError);
    expect(missing.result.current.error).toMatchObject({
      code: 'Failed',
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
    expect(native.presentPaymentSheet).toHaveBeenCalledWith(
      expect.objectContaining({
        timeout: 10,
        confirmSurfaceId: expect.any(String),
      })
    );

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

  it('drops a configuration that resolves after unmount', async () => {
    const stripe = client('pk_unmount');
    let resolveConfiguration: (value: CreatePaymentSheetOptions) => void = () =>
      undefined;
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
      resolveConfiguration(ready);
      await nextMacrotask();
    });
    expect(native.initPaymentSheet).not.toHaveBeenCalled();
  });

  it('keeps the ready sheet when an older configuration resolves after reload', async () => {
    const stripe = client('pk_stale_configuration');
    const pending: Array<(value: CreatePaymentSheetOptions) => void> = [];
    const { result } = renderHook(() =>
      usePaymentSheet({
        client: stripe,
        getConfiguration: () =>
          new Promise((resolve) => {
            pending.push(resolve);
          }),
      })
    );
    act(() => {
      result.current.reload();
    });
    expect(pending).toHaveLength(2);
    expect(native.initPaymentSheet).not.toHaveBeenCalled();
    await act(async () => {
      pending[1]?.(ready);
      await nextMacrotask();
    });
    await waitFor(() =>
      expect(native.initPaymentSheet).toHaveBeenCalledTimes(1)
    );
    await waitFor(() => expect(result.current.status).toBe('ready'));
    const liveSurface = initSurface(0);

    await act(async () => {
      pending[0]?.({ ...ready, merchantDisplayName: 'Stale Ltd.' });
      await nextMacrotask();
    });
    expect(native.initPaymentSheet).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe('ready');
    expect(result.current.error).toBeNull();
    await act(async () => {
      await expect(result.current.present()).resolves.toEqual({
        status: 'completed',
      });
    });
    expect(native.presentPaymentSheet).toHaveBeenCalledWith({
      confirmSurfaceId: liveSurface,
    });
  });

  it('drops an older sheet that finishes init after reload but before the newer configuration', async () => {
    const stripe = client('pk_older_init');
    const pending: Array<(value: CreatePaymentSheetOptions) => void> = [];
    const inits: Array<(value: object) => void> = [];
    native.initPaymentSheet.mockImplementation(
      () =>
        new Promise((resolve) => {
          inits.push(resolve);
        })
    );
    const staleConfirm = jest.fn(async () => ({
      clientSecret: 'pi_stale_secret',
    }));
    const { result } = renderHook(() =>
      usePaymentSheet({
        client: stripe,
        getConfiguration: () =>
          new Promise((resolve) => {
            pending.push(resolve);
          }),
      })
    );
    await act(async () => {
      pending[0]?.(flowConfiguration(staleConfirm));
      await nextMacrotask();
    });
    await waitFor(() =>
      expect(native.initPaymentSheet).toHaveBeenCalledTimes(1)
    );
    act(() => {
      result.current.reload();
    });
    expect(pending).toHaveLength(2);

    await act(async () => {
      inits[0]?.({});
      await nextMacrotask();
    });
    await waitFor(() => expect(result.current.status).toBe('loading'));
    expect(result.current.error).toBeNull();
    native.intentCreationCallback.mockClear();
    await act(async () => {
      DeviceEventEmitter.emit('onConfirmHandlerCallback', {
        confirmSurfaceId: initSurface(0),
        confirmRequestId: 'req-stale',
        paymentMethod: { id: 'pm_stale' },
        shouldSavePaymentMethod: false,
      });
      await nextMacrotask();
    });
    expect(staleConfirm).not.toHaveBeenCalled();
    expect(native.intentCreationCallback).toHaveBeenCalledTimes(1);
    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      confirmRequestId: 'req-stale',
      error: {
        code: 'Failed',
        message: 'This Payment Sheet is no longer active.',
        localizedMessage: 'This Payment Sheet is no longer active.',
      },
    });

    await act(async () => {
      pending[1]?.(ready);
      await nextMacrotask();
    });
    await waitFor(() =>
      expect(native.initPaymentSheet).toHaveBeenCalledTimes(2)
    );
    await act(async () => {
      inits[1]?.({});
      await nextMacrotask();
    });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => {
      await expect(result.current.present()).resolves.toEqual({
        status: 'completed',
      });
    });
    expect(native.presentPaymentSheet).toHaveBeenCalledWith({
      confirmSurfaceId: initSurface(1),
    });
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

  it('keeps the newer handle when an older init finishes later', async () => {
    const stripe = client('pk_reload_race');
    const resolvers: Array<(value: object) => void> = [];
    native.initPaymentSheet.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvers.push(resolve);
        })
    );
    const { result } = renderHook(() =>
      usePaymentSheet({
        client: stripe,
        getConfiguration: async () => ready,
      })
    );
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(native.initPaymentSheet).toHaveBeenCalledTimes(1);
    expect(resolvers).toHaveLength(1);
    await act(async () => {
      result.current.reload();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(resolvers).toHaveLength(2);
    const finishOlder = resolvers[0];
    const finishNewer = resolvers[1];
    if (finishOlder == null || finishNewer == null) {
      throw new Error('missing init');
    }
    await act(async () => {
      finishNewer({});
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    await act(async () => {
      finishOlder({});
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    expect(result.current.error).toBeNull();
    const calls = native.initPaymentSheet.mock.calls as Array<
      [{ confirmSurfaceId?: string }]
    >;
    const newerSurface = calls[1]?.[0]?.confirmSurfaceId;
    await act(async () => {
      await expect(result.current.present()).resolves.toEqual({
        status: 'completed',
      });
    });
    expect(native.presentPaymentSheet).toHaveBeenCalledWith({
      confirmSurfaceId: newerSurface,
    });
  });

  it('keeps the newer handle when an older init fails later', async () => {
    const stripe = client('pk_reload_fail');
    let rejectOlder: (error: Error) => void = () => undefined;
    native.initPaymentSheet.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectOlder = reject;
        })
    );
    const { result } = renderHook(() =>
      usePaymentSheet({
        client: stripe,
        getConfiguration: async () => ready,
      })
    );
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.status).toBe('loading');
    expect(native.initPaymentSheet).toHaveBeenCalledTimes(1);
    native.initPaymentSheet.mockResolvedValueOnce({});
    await act(async () => {
      result.current.reload();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    const calls = native.initPaymentSheet.mock.calls as Array<
      [{ confirmSurfaceId?: string }]
    >;
    const newerSurface = calls[1]?.[0]?.confirmSurfaceId;
    await act(async () => {
      rejectOlder(new Error('older failed'));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    expect(result.current.error).toBeNull();
    await act(async () => {
      await expect(result.current.present()).resolves.toEqual({
        status: 'completed',
      });
    });
    expect(native.presentPaymentSheet).toHaveBeenCalledWith({
      confirmSurfaceId: newerSurface,
    });
  });

  it('records every render across ready, disabled, enabled, and a client swap', async () => {
    const stripe = client('pk_render_a');
    const next = client('pk_render_b');
    const frames: Array<{
      status: string;
      stripe: StripeClient;
      inits: number;
      nativeClient: unknown;
    }> = [];
    const { result, rerender } = renderHook(
      (props: { enabled: boolean; stripe: StripeClient }) => {
        const sheet = usePaymentSheet({
          client: props.stripe,
          enabled: props.enabled,
          getConfiguration: async () => ready,
        });
        frames.push({
          status: sheet.status,
          stripe: props.stripe,
          inits: native.initPaymentSheet.mock.calls.length,
          nativeClient:
            native.initPaymentSheet.mock.calls[
              native.initPaymentSheet.mock.calls.length - 1
            ]?.[1],
        });
        return sheet;
      },
      { initialProps: { enabled: true, stripe } }
    );
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    const present = result.current.present;
    rerender({ enabled: false, stripe });
    expect(result.current.status).toBe('idle');
    rerender({ enabled: true, stripe });
    expect(result.current.status).not.toBe('ready');
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    const beforeSwap = frames.length;
    rerender({ enabled: true, stripe: next });
    expect(frames[beforeSwap]?.status).not.toBe('ready');
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    expect(result.current.present).toBe(present);
    let initsAtIdle = 0;
    let sawIdle = false;
    for (const frame of frames) {
      if (frame.status === 'idle') {
        sawIdle = true;
        initsAtIdle = frame.inits;
      }
      if (frame.status !== 'ready') {
        continue;
      }
      expect(frame.nativeClient).toEqual(resolveClientArgs(frame.stripe));
      if (sawIdle) {
        expect(frame.inits).toBeGreaterThan(initsAtIdle);
      }
    }
  });
});

describe('useFlowController', () => {
  it('renders loading once before the controller is ready', async () => {
    const stripe = client('pk_flow_render_count');
    const frames: string[] = [];
    const { result } = renderHook(() => {
      const flow = useFlowController({
        client: stripe,
        getConfiguration: async () => flowConfiguration(),
      });
      frames.push(flow.status);
      return flow;
    });
    expect(frames).toEqual(['loading']);
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    expect(frames).toEqual(['loading', 'ready']);
  });

  it('keeps the selected controller when an older configuration resolves after reload', async () => {
    const stripe = client('pk_flow_stale_configuration');
    native.initPaymentSheet.mockResolvedValue({
      paymentOption: { label: 'Card', image: 'img' },
    });
    const pending: Array<(value: CreatePaymentSheetOptions) => void> = [];
    const { result } = renderHook(() =>
      useFlowController({
        client: stripe,
        getConfiguration: () =>
          new Promise((resolve) => {
            pending.push(resolve);
          }),
      })
    );
    act(() => {
      result.current.reload();
    });
    expect(pending).toHaveLength(2);
    await act(async () => {
      pending[1]?.(flowConfiguration());
      await nextMacrotask();
    });
    await waitFor(() =>
      expect(native.initPaymentSheet).toHaveBeenCalledTimes(1)
    );
    expect(native.initPaymentSheet).toHaveBeenCalledWith(
      expect.objectContaining({ customFlow: true }),
      resolveClientArgs(stripe)
    );
    await waitFor(() => expect(result.current.status).toBe('selected'));
    const liveSurface = initSurface(0);

    await act(async () => {
      pending[0]?.({ ...flowConfiguration(), merchantDisplayName: 'Stale' });
      await nextMacrotask();
    });
    expect(native.initPaymentSheet).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe('selected');
    await act(async () => {
      await expect(result.current.confirm()).resolves.toEqual({
        status: 'completed',
      });
    });
    expect(native.confirmPaymentSheetPayment).toHaveBeenCalledWith({
      confirmSurfaceId: liveSurface,
    });
  });

  it('drops an older flow controller that finishes init after reload but before the newer configuration', async () => {
    const stripe = client('pk_flow_older_init');
    const pending: Array<(value: CreatePaymentSheetOptions) => void> = [];
    const inits: Array<(value: object) => void> = [];
    native.initPaymentSheet.mockImplementation(
      () =>
        new Promise((resolve) => {
          inits.push(resolve);
        })
    );
    const staleConfirm = jest.fn(async () => ({
      clientSecret: 'pi_stale_secret',
    }));
    const { result } = renderHook(() =>
      useFlowController({
        client: stripe,
        getConfiguration: () =>
          new Promise((resolve) => {
            pending.push(resolve);
          }),
      })
    );
    await act(async () => {
      pending[0]?.(flowConfiguration(staleConfirm));
      await nextMacrotask();
    });
    await waitFor(() =>
      expect(native.initPaymentSheet).toHaveBeenCalledTimes(1)
    );
    act(() => {
      result.current.reload();
    });
    expect(pending).toHaveLength(2);

    await act(async () => {
      inits[0]?.({});
      await nextMacrotask();
    });
    await waitFor(() => expect(result.current.status).toBe('loading'));
    expect(result.current.error).toBeNull();
    await expect(result.current.confirm()).rejects.toMatchObject({
      message: 'Payment Sheet is not ready to confirm.',
    });
    native.intentCreationCallback.mockClear();
    await act(async () => {
      DeviceEventEmitter.emit('onConfirmHandlerCallback', {
        confirmSurfaceId: initSurface(0),
        confirmRequestId: 'req-flow-stale',
        paymentMethod: { id: 'pm_stale' },
        shouldSavePaymentMethod: false,
      });
      await nextMacrotask();
    });
    expect(staleConfirm).not.toHaveBeenCalled();
    expect(native.intentCreationCallback).toHaveBeenCalledTimes(1);
    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      confirmRequestId: 'req-flow-stale',
      error: {
        code: 'Failed',
        message: 'This Payment Sheet is no longer active.',
        localizedMessage: 'This Payment Sheet is no longer active.',
      },
    });

    await act(async () => {
      pending[1]?.(flowConfiguration());
      await nextMacrotask();
    });
    await waitFor(() =>
      expect(native.initPaymentSheet).toHaveBeenCalledTimes(2)
    );
    await act(async () => {
      inits[1]?.({ paymentOption: { label: 'Card', image: 'img' } });
      await nextMacrotask();
    });
    await waitFor(() => expect(result.current.status).toBe('selected'));
    expect(native.initPaymentSheet).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ customFlow: true }),
      resolveClientArgs(stripe)
    );
    await act(async () => {
      await expect(result.current.confirm()).resolves.toEqual({
        status: 'completed',
      });
    });
    expect(native.confirmPaymentSheetPayment).toHaveBeenCalledWith({
      confirmSurfaceId: initSurface(1),
    });
  });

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

  it('keeps the selection when confirm is canceled so a later confirm reaches native', async () => {
    const result = await renderSelectedFlow('pk_flow_confirm_cancel');
    const confirmsBefore = native.confirmPaymentSheetPayment.mock.calls.length;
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
    expect(result.current.status).toBe('selected');
    expect(result.current.paymentOption).toEqual({
      label: 'Card',
      image: 'img',
    });

    native.confirmPaymentSheetPayment.mockResolvedValueOnce({});
    await act(async () => {
      await expect(result.current.confirm()).resolves.toEqual({
        status: 'completed',
      });
    });
    expect(native.confirmPaymentSheetPayment.mock.calls.length).toBe(
      confirmsBefore + 2
    );
    expect(result.current.status).toBe('ready');
  });

  it('keeps the option from a present dismissed with a selection', async () => {
    const result = await renderSelectedFlow('pk_flow_dismiss_option');
    native.presentPaymentSheet.mockResolvedValueOnce({
      paymentOption: { label: 'Visa', image: 'visa' },
      didCancel: true,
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
    const confirmsBefore = native.confirmPaymentSheetPayment.mock.calls.length;
    await act(async () => {
      await expect(result.current.confirm()).resolves.toEqual({
        status: 'completed',
      });
    });
    expect(native.confirmPaymentSheetPayment.mock.calls.length).toBe(
      confirmsBefore + 1
    );
  });

  it('stays selected when present fails after a selection', async () => {
    const result = await renderSelectedFlow('pk_flow_present_failed');
    native.presentPaymentSheet.mockResolvedValueOnce(notConfigured);
    await act(async () => {
      await expect(result.current.present()).resolves.toEqual({
        status: 'failed',
        error: expect.objectContaining({
          code: 'Failed',
          message: notConfigured.error.message,
        }),
      });
    });
    expect(result.current.status).toBe('selected');
    expect(result.current.paymentOption).toEqual({
      label: 'Card',
      image: 'img',
    });
    const confirmsBefore = native.confirmPaymentSheetPayment.mock.calls.length;
    await act(async () => {
      await expect(result.current.confirm()).resolves.toEqual({
        status: 'completed',
      });
    });
    expect(native.confirmPaymentSheetPayment.mock.calls.length).toBe(
      confirmsBefore + 1
    );
  });

  it('clears the option and returns to ready when present times out', async () => {
    const result = await renderSelectedFlow('pk_flow_present_timeout');
    native.presentPaymentSheet.mockResolvedValueOnce({
      error: { code: 'Timeout', message: 'The payment has timed out.' },
    });
    await act(async () => {
      await expect(result.current.present()).resolves.toEqual({
        status: 'failed',
        error: expect.objectContaining({ code: 'Timeout' }),
      });
    });
    expect(result.current.status).toBe('ready');
    expect(result.current.paymentOption).toBeUndefined();
    const confirmsBefore = native.confirmPaymentSheetPayment.mock.calls.length;
    await expect(result.current.confirm()).rejects.toMatchObject({
      message: 'Payment Sheet is not ready to confirm.',
    });
    expect(native.confirmPaymentSheetPayment.mock.calls.length).toBe(
      confirmsBefore
    );

    const presentsBefore = native.presentPaymentSheet.mock.calls.length;
    native.presentPaymentSheet.mockResolvedValueOnce({
      paymentOption: { label: 'Visa', image: 'visa' },
    });
    await act(async () => {
      await expect(result.current.present()).resolves.toEqual({
        status: 'selected',
        paymentOption: { label: 'Visa', image: 'visa' },
      });
    });
    expect(native.presentPaymentSheet.mock.calls.length).toBe(
      presentsBefore + 1
    );
  });

  it('clears the option when present is canceled without a selection, and a later failed present stays ready', async () => {
    const result = await renderSelectedFlow('pk_flow_present_canceled');
    native.presentPaymentSheet.mockResolvedValueOnce({
      error: {
        code: 'Canceled',
        message: 'The payment option selection flow has been canceled',
      },
    });
    await act(async () => {
      await expect(result.current.present()).resolves.toEqual({
        status: 'canceled',
      });
    });
    expect(result.current.status).toBe('ready');
    expect(result.current.paymentOption).toBeUndefined();
    await expect(result.current.confirm()).rejects.toMatchObject({
      message: 'Payment Sheet is not ready to confirm.',
    });

    native.presentPaymentSheet.mockResolvedValueOnce(notConfigured);
    await act(async () => {
      await expect(result.current.present()).resolves.toMatchObject({
        status: 'failed',
      });
    });
    expect(result.current.status).toBe('ready');
    expect(result.current.paymentOption).toBeUndefined();
    await expect(result.current.confirm()).rejects.toMatchObject({
      message: 'Payment Sheet is not ready to confirm.',
    });
    expect(native.confirmPaymentSheetPayment).not.toHaveBeenCalled();
  });

  it('stays ready when present fails with no prior selection', async () => {
    const stripe = client('pk_flow_present_failed_ready');
    const { result } = renderHook(() =>
      useFlowController({
        client: stripe,
        getConfiguration: async () => flowConfiguration(),
      })
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    native.presentPaymentSheet.mockResolvedValueOnce(notConfigured);
    await act(async () => {
      await expect(result.current.present()).resolves.toMatchObject({
        status: 'failed',
      });
    });
    expect(result.current.status).toBe('ready');
    expect(result.current.paymentOption).toBeUndefined();
    await expect(result.current.confirm()).rejects.toMatchObject({
      message: 'Payment Sheet is not ready to confirm.',
    });
    expect(native.confirmPaymentSheetPayment).not.toHaveBeenCalled();
  });

  it('keeps the option from update when a later present fails', async () => {
    const stripe = client('pk_flow_update_then_failed');
    const { result } = renderHook(() =>
      useFlowController({
        client: stripe,
        getConfiguration: async () => flowConfiguration(),
      })
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    native.initPaymentSheet.mockResolvedValueOnce({
      paymentOption: { label: 'Visa', image: 'visa' },
    });
    await act(async () => {
      await result.current.update(flowPatch());
    });
    expect(result.current.status).toBe('selected');

    native.presentPaymentSheet.mockResolvedValueOnce(notConfigured);
    await act(async () => {
      await expect(result.current.present()).resolves.toMatchObject({
        status: 'failed',
      });
    });
    expect(result.current.status).toBe('selected');
    expect(result.current.paymentOption).toEqual({
      label: 'Visa',
      image: 'visa',
    });
    const confirmsBefore = native.confirmPaymentSheetPayment.mock.calls.length;
    await act(async () => {
      await expect(result.current.confirm()).resolves.toEqual({
        status: 'completed',
      });
    });
    expect(native.confirmPaymentSheetPayment.mock.calls.length).toBe(
      confirmsBefore + 1
    );
  });

  it('keeps the option returned by confirm when a later present fails', async () => {
    const result = await renderSelectedFlow('pk_flow_confirm_option_failed');
    native.confirmPaymentSheetPayment.mockResolvedValueOnce({
      paymentOption: { label: 'Bank', image: 'bank' },
    });
    await act(async () => {
      await result.current.confirm();
    });
    expect(result.current.status).toBe('selected');

    native.presentPaymentSheet.mockResolvedValueOnce(notConfigured);
    await act(async () => {
      await expect(result.current.present()).resolves.toMatchObject({
        status: 'failed',
      });
    });
    expect(result.current.status).toBe('selected');
    expect(result.current.paymentOption).toEqual({
      label: 'Bank',
      image: 'bank',
    });
  });

  it('stays ready when confirm completes and then present fails', async () => {
    const result = await renderSelectedFlow('pk_flow_completed_then_failed');
    await act(async () => {
      await expect(result.current.confirm()).resolves.toEqual({
        status: 'completed',
      });
    });
    expect(result.current.status).toBe('ready');
    expect(result.current.paymentOption).toEqual({
      label: 'Card',
      image: 'img',
    });

    const confirmsBefore = native.confirmPaymentSheetPayment.mock.calls.length;
    const presentsBefore = native.presentPaymentSheet.mock.calls.length;
    native.presentPaymentSheet.mockResolvedValueOnce(notConfigured);
    await act(async () => {
      await expect(result.current.present()).resolves.toMatchObject({
        status: 'failed',
      });
    });
    expect(native.presentPaymentSheet.mock.calls.length).toBe(
      presentsBefore + 1
    );
    expect(result.current.status).toBe('ready');
    expect(result.current.paymentOption).toEqual({
      label: 'Card',
      image: 'img',
    });
    await expect(result.current.confirm()).rejects.toMatchObject({
      message: 'Payment Sheet is not ready to confirm.',
    });
    expect(native.confirmPaymentSheetPayment.mock.calls.length).toBe(
      confirmsBefore
    );
  });

  it('keeps the status written by an update that settles while a failing present is open', async () => {
    const result = await renderSelectedFlow('pk_flow_update_during_present');
    let releaseUpdate: (value: object) => void = () => undefined;
    native.initPaymentSheet.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseUpdate = resolve;
        })
    );
    let updating: Promise<unknown> = Promise.resolve();
    act(() => {
      updating = result.current.update(flowPatch());
    });

    let releasePresent: (value: object) => void = () => undefined;
    native.presentPaymentSheet.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releasePresent = resolve;
        })
    );
    let presented: Promise<unknown> = Promise.resolve();
    act(() => {
      presented = result.current.present();
    });
    expect(result.current.status).toBe('presenting');

    await act(async () => {
      releaseUpdate({});
      await updating;
    });
    expect(result.current.status).toBe('ready');
    expect(result.current.paymentOption).toBeUndefined();

    await act(async () => {
      releasePresent({
        error: {
          code: 'Failed',
          message: 'This Payment Sheet is no longer active.',
        },
      });
      await presented;
    });
    expect(result.current.status).toBe('ready');
    expect(result.current.paymentOption).toBeUndefined();
    await expect(result.current.confirm()).rejects.toMatchObject({
      message: 'Payment Sheet is not ready to confirm.',
    });
    expect(native.confirmPaymentSheetPayment).not.toHaveBeenCalled();
  });

  it('keeps the payment option returned by update', async () => {
    const stripe = client('pk_flow_option');
    native.initPaymentSheet.mockResolvedValueOnce({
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
    expect(result.current.paymentOption).toEqual({
      label: 'Card',
      image: 'img',
    });
    native.initPaymentSheet.mockResolvedValueOnce({
      paymentOption: { label: 'Visa', image: 'visa' },
    });
    await act(async () => {
      await expect(
        result.current.update({
          mode: {
            type: 'payment',
            amount: 250,
            currencyCode: 'usd',
            captureMethod: 'Automatic',
          },
        })
      ).resolves.toBe('succeeded');
    });
    expect(result.current.paymentOption).toEqual({
      label: 'Visa',
      image: 'visa',
    });
    expect(result.current.status).toBe('selected');
  });

  it('sets status to selected when update returns a payment option', async () => {
    const stripe = client('pk_flow_select');
    const { result } = renderHook(() =>
      useFlowController({
        client: stripe,
        getConfiguration: async () => flowConfiguration(),
      })
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    await expect(result.current.confirm()).rejects.toMatchObject({
      message: 'Payment Sheet is not ready to confirm.',
    });

    native.initPaymentSheet.mockResolvedValueOnce({
      paymentOption: { label: 'Visa', image: 'visa' },
    });
    await act(async () => {
      await result.current.update(flowPatch());
    });
    expect(result.current.status).toBe('selected');
    expect(result.current.paymentOption).toEqual({
      label: 'Visa',
      image: 'visa',
    });
    await act(async () => {
      await expect(result.current.confirm()).resolves.toEqual({
        status: 'completed',
      });
    });
  });

  it('sets status to ready when update clears the payment option', async () => {
    const stripe = client('pk_flow_clear');
    let paymentOption: PaymentOptionDisplayData | undefined = {
      label: 'Card',
      image: 'img',
    };
    let confirmed = false;
    const controller: FlowController = {
      status: 'ready',
      get paymentOption() {
        return paymentOption;
      },
      present: async () => ({ status: 'completed' }),
      update: async () => {
        paymentOption = undefined;
        return 'succeeded';
      },
      confirm: async () => {
        confirmed = true;
        return { status: 'completed' };
      },
      destroy: async () => undefined,
    };
    (createFlowController as jest.Mock).mockImplementationOnce(
      async () => controller
    );
    const { result } = renderHook(() =>
      useFlowController({
        client: stripe,
        getConfiguration: async () => flowConfiguration(),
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
    await act(async () => {
      await result.current.update(flowPatch());
    });
    expect(result.current.paymentOption).toBeUndefined();
    expect(result.current.status).toBe('ready');
    await expect(result.current.confirm()).rejects.toMatchObject({
      message: 'Payment Sheet is not ready to confirm.',
    });
    expect(confirmed).toBe(false);
  });

  it('does not apply an update after reload replaces the handle', async () => {
    const stripe = client('pk_flow_reload');
    native.initPaymentSheet.mockResolvedValueOnce({
      paymentOption: { label: 'Card', image: 'img' },
    });
    const { result } = renderHook(() =>
      useFlowController({
        client: stripe,
        getConfiguration: async () => flowConfiguration(),
      })
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('selected');

    let releaseUpdate: (value: object) => void = () => undefined;
    native.initPaymentSheet.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseUpdate = resolve;
        })
    );
    let updating: Promise<unknown> = Promise.resolve();
    act(() => {
      updating = result.current.update(flowPatch());
    });

    native.initPaymentSheet.mockResolvedValueOnce({
      paymentOption: { label: 'Bank', image: 'bank' },
    });
    await act(async () => {
      result.current.reload();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.paymentOption).toEqual({
      label: 'Bank',
      image: 'bank',
    });
    expect(result.current.status).toBe('selected');

    await act(async () => {
      releaseUpdate({ paymentOption: { label: 'Visa', image: 'visa' } });
      await updating;
    });
    expect(result.current.paymentOption).toEqual({
      label: 'Bank',
      image: 'bank',
    });
    expect(result.current.status).toBe('selected');
  });

  it('does not apply a present that settles after reload', async () => {
    const stripe = client('pk_late_present');
    native.initPaymentSheet.mockResolvedValue({
      paymentOption: { label: 'Card', image: 'img' },
    });
    let resolveReload: (value: CreatePaymentSheetOptions) => void = () =>
      undefined;
    const getConfiguration = jest.fn();
    getConfiguration.mockImplementationOnce(async () => flowConfiguration());
    getConfiguration.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveReload = resolve;
        })
    );
    const { result } = renderHook(() =>
      useFlowController({ client: stripe, getConfiguration })
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('selected');
    expect(result.current.paymentOption).toEqual({
      label: 'Card',
      image: 'img',
    });

    let releasePresent: (value: object) => void = () => undefined;
    native.presentPaymentSheet.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releasePresent = resolve;
        })
    );
    let presented: Promise<unknown> = Promise.resolve();
    act(() => {
      presented = result.current.present();
    });
    expect(result.current.status).toBe('presenting');
    act(() => {
      result.current.reload();
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('loading');
    expect(result.current.paymentOption).toBeUndefined();

    await act(async () => {
      releasePresent({ paymentOption: { label: 'Visa', image: 'visa' } });
      await presented;
    });
    await expect(presented).resolves.toEqual({
      status: 'selected',
      paymentOption: { label: 'Visa', image: 'visa' },
    });
    expect(result.current.status).toBe('loading');
    expect(result.current.paymentOption).toBeUndefined();

    native.initPaymentSheet.mockResolvedValueOnce({
      paymentOption: { label: 'Bank', image: 'bank' },
    });
    await act(async () => {
      resolveReload(flowConfiguration());
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.status).toBe('selected');
    expect(result.current.paymentOption).toEqual({
      label: 'Bank',
      image: 'bank',
    });
  });

  it('does not record a present failure that settles after reload', async () => {
    const stripe = client('pk_late_present_error');
    native.initPaymentSheet.mockResolvedValue({
      paymentOption: { label: 'Card', image: 'img' },
    });
    let resolveReload: (value: CreatePaymentSheetOptions) => void = () =>
      undefined;
    const getConfiguration = jest.fn();
    getConfiguration.mockImplementationOnce(async () => flowConfiguration());
    getConfiguration.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveReload = resolve;
        })
    );
    const { result } = renderHook(() =>
      useFlowController({ client: stripe, getConfiguration })
    );
    await act(async () => {
      await Promise.resolve();
    });
    let rejectPresent: (reason: Error) => void = () => undefined;
    native.presentPaymentSheet.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectPresent = reject;
        })
    );
    let presented: Promise<unknown> = Promise.resolve();
    act(() => {
      presented = result.current.present();
    });
    act(() => {
      result.current.reload();
    });
    await act(async () => {
      await Promise.resolve();
    });
    await act(async () => {
      rejectPresent(new Error('late failure'));
      await expect(presented).rejects.toThrow('late failure');
    });
    expect(result.current.status).toBe('loading');
    expect(result.current.error).toBeNull();
    expect(result.current.paymentOption).toBeUndefined();
    native.initPaymentSheet.mockResolvedValueOnce({});
    await act(async () => {
      resolveReload(flowConfiguration());
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    expect(result.current.error).toBeNull();
  });

  it('does not apply a confirm that settles after reload', async () => {
    const stripe = client('pk_late_confirm');
    native.initPaymentSheet.mockResolvedValue({
      paymentOption: { label: 'Card', image: 'img' },
    });
    let resolveReload: (value: CreatePaymentSheetOptions) => void = () =>
      undefined;
    const getConfiguration = jest.fn();
    getConfiguration.mockImplementationOnce(async () => flowConfiguration());
    getConfiguration.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveReload = resolve;
        })
    );
    const { result } = renderHook(() =>
      useFlowController({ client: stripe, getConfiguration })
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('selected');
    let releaseConfirm: (value: object) => void = () => undefined;
    native.confirmPaymentSheetPayment.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseConfirm = resolve;
        })
    );
    let confirming: Promise<unknown> = Promise.resolve();
    act(() => {
      confirming = result.current.confirm();
    });
    expect(result.current.status).toBe('confirming');
    act(() => {
      result.current.reload();
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('loading');
    expect(result.current.paymentOption).toBeUndefined();
    await act(async () => {
      releaseConfirm({ paymentOption: { label: 'Visa', image: 'visa' } });
      await confirming;
    });
    await expect(confirming).resolves.toEqual({
      status: 'selected',
      paymentOption: { label: 'Visa', image: 'visa' },
    });
    expect(result.current.status).toBe('loading');
    expect(result.current.error).toBeNull();
    expect(result.current.paymentOption).toBeUndefined();
    native.initPaymentSheet.mockResolvedValueOnce({});
    await act(async () => {
      resolveReload(flowConfiguration());
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    expect(result.current.paymentOption).toBeUndefined();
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
    expect(result.current.error).toBeInstanceOf(StripeError);
    expect(result.current.error).not.toBeInstanceOf(TypeError);
    expect(result.current.error).toMatchObject({
      code: 'Failed',
      message:
        'useFlowController requires a StripeClient. Pass { client } or mount StripeClientProvider.',
    });
    await expect(result.current.confirm()).rejects.toMatchObject({
      message: 'Payment Sheet is not ready to confirm.',
    });
  });
});
