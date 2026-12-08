import {
  DeviceEventEmitter,
  Platform,
  TurboModuleRegistry,
} from 'react-native';
import { act, renderHook } from '@testing-library/react-native';
import {
  FailedError,
  createStripeClient,
  resolveClientArgs,
  useStripeClient,
  type StripeClient,
} from '@stripe/react-native-core';
import { useEmbeddedPaymentElement } from '../src';
import type { CreateEmbeddedPaymentElementOptions } from '../src';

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
  createEmbeddedPaymentElement: jest.fn(),
  confirmEmbeddedPaymentElement: jest.fn(),
  updateEmbeddedPaymentElement: jest.fn(),
  clearEmbeddedPaymentOption: jest.fn(),
  intentCreationCallback: jest.fn(),
  confirmationTokenCreationCallback: jest.fn(),
  customPaymentMethodResultCallback: jest.fn(),
  configureOrderTracking: jest.fn(),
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
    onConfirm: async () => ({ clientSecret: 'pi_hook_secret_value' }),
  },
};

function client(publishableKey: string): StripeClient {
  return createStripeClient({ publishableKey });
}

beforeEach(() => {
  Platform.OS = 'ios';
  contextClient.mockReset();
  contextClient.mockReturnValue(null);
  Object.values(native).forEach((method) => method.mockReset());
  native.createEmbeddedPaymentElement.mockResolvedValue(null);
  native.confirmEmbeddedPaymentElement.mockResolvedValue({
    status: 'completed',
  });
  native.updateEmbeddedPaymentElement.mockResolvedValue({
    status: 'succeeded',
  });
  native.clearEmbeddedPaymentOption.mockResolvedValue(undefined);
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
  DeviceEventEmitter.removeAllListeners(
    'embeddedPaymentElementDidUpdatePaymentOption'
  );
  DeviceEventEmitter.removeAllListeners('embeddedPaymentElementLoadingFailed');
  DeviceEventEmitter.removeAllListeners('onConfirmHandlerCallback');
  jest.restoreAllMocks();
});

describe('useEmbeddedPaymentElement', () => {
  it('stays idle until enabled and then loads the provider client', async () => {
    const stripe = client('pk_context');
    contextClient.mockReturnValue(stripe);
    const getConfiguration = jest.fn(async () => ready);
    const { result, rerender } = renderHook(
      (props: { enabled: boolean }) =>
        useEmbeddedPaymentElement({
          enabled: props.enabled,
          getConfiguration,
        }),
      { initialProps: { enabled: false } }
    );
    expect(result.current.status).toBe('idle');
    expect(result.current.error).toBeNull();
    expect(result.current.controller).toBeNull();
    expect(getConfiguration).not.toHaveBeenCalled();
    rerender({ enabled: true });
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    expect(native.createEmbeddedPaymentElement).toHaveBeenCalledWith(
      expect.any(Object),
      expect.any(Object),
      resolveClientArgs(stripe)
    );
  });

  it('prefers the client passed to the hook', async () => {
    const outer = client('pk_outer');
    const inner = client('pk_inner');
    contextClient.mockReturnValue(outer);
    const { result } = renderHook(() =>
      useEmbeddedPaymentElement({
        client: inner,
        getConfiguration: async () => ready,
      })
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(native.createEmbeddedPaymentElement).toHaveBeenCalledWith(
      expect.any(Object),
      expect.any(Object),
      resolveClientArgs(inner)
    );
    expect(result.current.status).toBe('ready');
    expect(result.current.error).toBeNull();
    expect(result.current.controller?.status).toBe('ready');
  });

  it('reports a load failure, a missing client, and a non-error failure', async () => {
    const stripe = client('pk_load_error');
    const { result } = renderHook(() =>
      useEmbeddedPaymentElement({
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
    await expect(result.current.confirm()).rejects.toMatchObject({
      message: 'Embedded Payment Element is not ready.',
    });
    await expect(result.current.update()).rejects.toMatchObject({
      message: 'Embedded Payment Element is not ready.',
    });
    await expect(result.current.clear()).rejects.toMatchObject({
      message: 'Embedded Payment Element is not ready.',
    });

    const missing = renderHook(() =>
      useEmbeddedPaymentElement({ getConfiguration: async () => ready })
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(missing.result.current.status).toBe('error');
    expect(missing.result.current.error).toMatchObject({
      message:
        'useEmbeddedPaymentElement requires a StripeClient. Pass { client } or mount StripeClientProvider.',
    });

    const wrapped = renderHook(() =>
      useEmbeddedPaymentElement({
        client: stripe,
        getConfiguration: async () => {
          throw 'nope';
        },
      })
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(wrapped.result.current.error).toMatchObject({
      code: 'Failed',
      message: 'The operation failed',
    });
  });

  it('confirms, updates, clears, reloads, and records a later load failure', async () => {
    const stripe = client('pk_ready');
    const onConfirm = jest.fn(async () => ({
      clientSecret: 'pi_hook_secret_value',
    }));
    const onPaymentOptionChange = jest.fn();
    const getConfiguration = jest.fn(async () => ({
      ...ready,
      onPaymentOptionChange,
      intent: { ...ready.intent, onConfirm },
    }));
    native.confirmEmbeddedPaymentElement.mockImplementationOnce(() => {
      return result.current.confirm().then(
        () => {
          throw new Error('second confirm resolved');
        },
        (error: Error) => {
          expect(error.message).toBe('Embedded Payment Element is not ready.');
          return { status: 'completed' };
        }
      );
    });
    const { result } = renderHook(() =>
      useEmbeddedPaymentElement({ client: stripe, getConfiguration })
    );
    await act(async () => {
      await Promise.resolve();
    });
    await act(async () => {
      await expect(result.current.confirm()).resolves.toEqual({
        status: 'completed',
      });
    });
    expect(result.current.status).toBe('ready');

    native.confirmEmbeddedPaymentElement.mockRejectedValueOnce(
      new Error('confirm down')
    );
    await act(async () => {
      await expect(result.current.confirm()).rejects.toMatchObject({
        message: 'confirm down',
      });
    });
    expect(result.current.status).toBe('error');
    await expect(result.current.update()).rejects.toMatchObject({
      message: 'Embedded Payment Element is not ready.',
    });
    await expect(result.current.clear()).rejects.toMatchObject({
      message: 'Embedded Payment Element is not ready.',
    });

    let reloaded: Promise<void> = Promise.resolve();
    act(() => {
      reloaded = result.current.reload();
    });
    await act(async () => {
      await reloaded;
    });
    expect(getConfiguration).toHaveBeenCalledTimes(2);
    expect(result.current.status).toBe('ready');
    await expect(
      result.current.update({
        mode: {
          type: 'payment',
          amount: 20,
          currencyCode: 'USD',
          captureMethod: 'Automatic',
        },
      })
    ).resolves.toBe('succeeded');
    await act(async () => {
      await result.current.clear();
    });
    expect(native.clearEmbeddedPaymentOption).toHaveBeenCalledWith(-1);
    await act(async () => {
      DeviceEventEmitter.emit('embeddedPaymentElementDidUpdatePaymentOption', {
        paymentOption: { label: 'Card', image: 'img' },
      });
    });
    expect(result.current.paymentOption).toEqual({
      label: 'Card',
      image: 'img',
    });
    expect(onPaymentOptionChange).toHaveBeenCalledWith({
      label: 'Card',
      image: 'img',
    });
    expect(
      DeviceEventEmitter.listenerCount(
        'embeddedPaymentElementDidUpdatePaymentOption'
      )
    ).toBe(1);
    await act(async () => {
      DeviceEventEmitter.emit('embeddedPaymentElementDidUpdatePaymentOption', {
        paymentOption: null,
      });
    });
    expect(result.current.paymentOption).toBeUndefined();
    expect(onPaymentOptionChange).toHaveBeenCalledWith(null);

    await act(async () => {
      DeviceEventEmitter.emit('embeddedPaymentElementLoadingFailed', {
        message: 'element failed',
      });
    });
    expect(result.current.status).toBe('error');
    expect(result.current.error?.message).toBe('element failed');
    await act(async () => {
      DeviceEventEmitter.emit('embeddedPaymentElementLoadingFailed', {
        message: 'element failed again',
      });
    });
    expect(result.current.error?.message).toBe('element failed again');
    DeviceEventEmitter.emit('onConfirmHandlerCallback', {
      paymentMethod: { id: 'pm_late' },
      shouldSavePaymentMethod: false,
    });
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('keeps ready when a load failure arrives during update', async () => {
    const stripe = client('pk_update_fail');
    native.updateEmbeddedPaymentElement.mockImplementation(async () => {
      DeviceEventEmitter.emit('embeddedPaymentElementLoadingFailed', {
        message: 'update failed',
      });
      return null;
    });
    const { result } = renderHook(() =>
      useEmbeddedPaymentElement({
        client: stripe,
        getConfiguration: async () => ready,
      })
    );
    await act(async () => {
      await Promise.resolve();
    });
    await act(async () => {
      await expect(
        result.current.update({
          mode: {
            type: 'payment',
            amount: 5,
            currencyCode: 'USD',
            captureMethod: 'Automatic',
          },
        })
      ).resolves.toBe('failed');
    });
    expect(result.current.status).toBe('ready');
    expect(result.current.error).toBeNull();
  });

  it('rejects confirm, update, clear, and reload while disabled', async () => {
    const stripe = client('pk_disabled');
    const { result, rerender } = renderHook(
      (props: { enabled: boolean }) =>
        useEmbeddedPaymentElement({
          client: stripe,
          enabled: props.enabled,
          getConfiguration: async () => ready,
        }),
      { initialProps: { enabled: true } }
    );
    await act(async () => {
      await Promise.resolve();
    });
    rerender({ enabled: false });
    expect(result.current.status).toBe('idle');
    expect(result.current.error).toBeNull();
    expect(result.current.controller).toBeNull();
    expect(result.current.paymentOption).toBeUndefined();
    await expect(result.current.confirm()).rejects.toMatchObject({
      message: 'Embedded Payment Element is disabled.',
    });
    await expect(result.current.update()).rejects.toMatchObject({
      message: 'Embedded Payment Element is disabled.',
    });
    await expect(result.current.clear()).rejects.toMatchObject({
      message: 'Embedded Payment Element is disabled.',
    });
    await expect(result.current.reload()).rejects.toMatchObject({
      message: 'Embedded Payment Element is disabled.',
    });
    await act(async () => {
      DeviceEventEmitter.emit('embeddedPaymentElementLoadingFailed', {
        message: 'ignored',
      });
      DeviceEventEmitter.emit('embeddedPaymentElementDidUpdatePaymentOption', {
        paymentOption: { label: 'Card', image: 'img' },
      });
    });
    expect(result.current.status).toBe('idle');
    expect(result.current.paymentOption).toBeUndefined();
  });

  it('destroys the element when configuration resolves after unmount or a newer load', async () => {
    const stripe = client('pk_unmount');
    let resolveConfiguration: (
      value: CreateEmbeddedPaymentElementOptions
    ) => void = () => undefined;
    const onConfirm = jest.fn(async () => ({
      clientSecret: 'pi_late_secret',
    }));
    const { unmount } = renderHook(() =>
      useEmbeddedPaymentElement({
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
      });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(native.createEmbeddedPaymentElement).toHaveBeenCalledTimes(1);
    DeviceEventEmitter.emit('onConfirmHandlerCallback', {
      paymentMethod: { id: 'pm_late' },
      shouldSavePaymentMethod: false,
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(onConfirm).not.toHaveBeenCalled();

    const pending: Array<(value: CreateEmbeddedPaymentElementOptions) => void> =
      [];
    const replaced = renderHook(() =>
      useEmbeddedPaymentElement({
        client: stripe,
        getConfiguration: () =>
          new Promise((resolve) => {
            pending.push(resolve);
          }),
      })
    );
    let reloaded: Promise<void> = Promise.resolve();
    act(() => {
      reloaded = replaced.result.current.reload();
    });
    expect(pending).toHaveLength(2);
    const supersededConfirm = jest.fn(async () => ({
      clientSecret: 'pi_superseded_secret',
    }));
    const liveConfirm = jest.fn(async () => ({
      clientSecret: 'pi_live_secret',
    }));
    pending[0]?.({
      ...ready,
      intent: { ...ready.intent, onConfirm: supersededConfirm },
    });
    pending[1]?.({
      ...ready,
      intent: { ...ready.intent, onConfirm: liveConfirm },
    });
    await act(async () => {
      await reloaded;
    });
    expect(replaced.result.current.status).toBe('ready');
    const createCalls = native.createEmbeddedPaymentElement.mock.calls;
    const liveSurface = (
      createCalls[createCalls.length - 1]?.[1] as {
        confirmSurfaceId?: string;
      }
    ).confirmSurfaceId;
    await act(async () => {
      DeviceEventEmitter.emit('onConfirmHandlerCallback', {
        confirmSurfaceId: liveSurface,
        confirmRequestId: 'req-embedded',
        paymentMethod: { id: 'pm_live' },
        shouldSavePaymentMethod: true,
      });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(supersededConfirm).not.toHaveBeenCalled();
    expect(liveConfirm).toHaveBeenCalledTimes(1);
    expect(liveConfirm).toHaveBeenCalledWith({
      type: 'paymentMethod',
      paymentMethod: { id: 'pm_live' },
      shouldSavePaymentMethod: true,
    });
    expect(native.intentCreationCallback).toHaveBeenCalledTimes(1);
    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      confirmRequestId: 'req-embedded',
      clientSecret: 'pi_live_secret',
    });
  });

  it('keeps the newer element when an older create finishes later', async () => {
    const stripe = client('pk_race');
    const resolvers: Array<(value: null) => void> = [];
    native.createEmbeddedPaymentElement.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvers.push(resolve);
        })
    );
    const configs: Array<(value: CreateEmbeddedPaymentElementOptions) => void> =
      [];
    const olderConfirm = jest.fn(async () => ({
      clientSecret: 'pi_old_secret_aaa',
    }));
    const newerConfirm = jest.fn(async () => ({
      clientSecret: 'pi_new_secret_bbb',
    }));
    const { result } = renderHook(() =>
      useEmbeddedPaymentElement({
        client: stripe,
        getConfiguration: () =>
          new Promise((resolve) => {
            configs.push(resolve);
          }),
      })
    );
    expect(configs).toHaveLength(1);
    let reloaded: Promise<void> = Promise.resolve();
    act(() => {
      reloaded = result.current.reload();
    });
    expect(configs).toHaveLength(2);
    const firstConfig = configs[0];
    const secondConfig = configs[1];
    if (firstConfig == null || secondConfig == null) {
      throw new Error('missing configuration');
    }
    await act(async () => {
      firstConfig({
        ...ready,
        intent: { ...ready.intent, onConfirm: olderConfirm },
      });
      secondConfig({
        ...ready,
        intent: { ...ready.intent, onConfirm: newerConfirm },
      });
      await Promise.resolve();
      await Promise.resolve();
    });
    const finishOlder = resolvers[0];
    const finishNewer = resolvers[1];
    if (finishOlder == null || finishNewer == null) {
      throw new Error('missing create');
    }
    await act(async () => {
      finishNewer(null);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    const newer = result.current.controller;
    expect(newer?.status).toBe('ready');
    await act(async () => {
      finishOlder(null);
      await reloaded;
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    expect(result.current.controller).toBe(newer);
    expect(newer?.status).toBe('ready');
    expect(olderConfirm).not.toHaveBeenCalled();
    expect(newerConfirm).not.toHaveBeenCalled();
  });

  it('ignores a load error that arrives after unmount', async () => {
    const stripe = client('pk_unmount_error');
    let rejectConfiguration: (error: Error) => void = () => undefined;
    const { unmount } = renderHook(() =>
      useEmbeddedPaymentElement({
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
    expect(native.createEmbeddedPaymentElement).not.toHaveBeenCalled();
  });

  it('resolves reload when the next load fails', async () => {
    const stripe = client('pk_reload_error');
    const getConfiguration = jest
      .fn()
      .mockResolvedValueOnce(ready)
      .mockRejectedValueOnce(new FailedError('reload failed'));
    const { result } = renderHook(() =>
      useEmbeddedPaymentElement({ client: stripe, getConfiguration })
    );
    await act(async () => {
      await Promise.resolve();
    });
    let reloaded: Promise<void> = Promise.resolve();
    act(() => {
      reloaded = result.current.reload();
    });
    await act(async () => {
      await reloaded;
    });
    expect(result.current.status).toBe('error');
    expect(result.current.error?.message).toBe('reload failed');
  });
});
