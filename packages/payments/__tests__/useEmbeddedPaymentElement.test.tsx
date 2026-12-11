import {
  DeviceEventEmitter,
  Platform,
  TurboModuleRegistry,
} from 'react-native';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import {
  FailedError,
  createStripeClient,
  resolveClientArgs,
  useStripeClient,
  type StripeClient,
} from '@stripe/react-native-core';
import { useEmbeddedPaymentElement } from '../src';
import {
  attachEmbeddedPaymentElementView,
  embeddedPaymentElementViewProps,
} from '../src/embeddedPaymentElement';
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

function nextMacrotask(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function createSurface(index: number): string | undefined {
  return (
    native.createEmbeddedPaymentElement.mock.calls[index]?.[1] as {
      confirmSurfaceId?: string;
    }
  ).confirmSurfaceId;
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
  // Retired embedded responders stay registered for the process lifetime.
  // Clearing confirm events would drop them while retiredEmbeddedSubs stays set.
  [
    'onOrderTrackingCallback',
    'embeddedPaymentElementFormSheetConfirmComplete',
    'embeddedPaymentElementRowSelectionImmediateAction',
    'embeddedPaymentElementDidUpdatePaymentOption',
    'embeddedPaymentElementLoadingFailed',
    'embeddedPaymentElementUpdateComplete',
  ].forEach((event) => DeviceEventEmitter.removeAllListeners(event));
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
    expect(native.updateEmbeddedPaymentElement).toHaveBeenLastCalledWith(
      expect.objectContaining({
        mode: expect.objectContaining({ amount: 20 }),
      })
    );
    await act(async () => {
      await result.current.clear();
    });
    const created = native.createEmbeddedPaymentElement.mock.calls;
    const configuration = created[created.length - 1]?.[1] as {
      confirmSurfaceId?: string;
    };
    expect(native.clearEmbeddedPaymentOption).toHaveBeenCalledWith(
      -1,
      configuration.confirmSurfaceId
    );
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
        confirmSurfaceId: configuration.confirmSurfaceId,
        failureKind: 'configure',
      });
    });
    expect(result.current.status).toBe('error');
    expect(result.current.error?.message).toBe('element failed');
    await act(async () => {
      DeviceEventEmitter.emit('embeddedPaymentElementLoadingFailed', {
        message: 'element failed again',
        confirmSurfaceId: configuration.confirmSurfaceId,
        failureKind: 'configure',
      });
    });
    expect(result.current.error?.message).toBe('element failed again');
    const failedSurface = (
      native.createEmbeddedPaymentElement.mock.calls[
        native.createEmbeddedPaymentElement.mock.calls.length - 1
      ]?.[1] as {
        confirmSurfaceId?: string;
      }
    ).confirmSurfaceId;
    DeviceEventEmitter.emit('onConfirmHandlerCallback', {
      confirmSurfaceId: failedSurface,
      confirmRequestId: 'req-embedded',
      paymentMethod: { id: 'pm_late' },
      shouldSavePaymentMethod: false,
    });
    expect(onConfirm).not.toHaveBeenCalled();
    expect(native.intentCreationCallback).not.toHaveBeenCalledWith(
      expect.objectContaining({ clientSecret: expect.anything() })
    );
  });

  it('keeps ready when a load failure arrives during update', async () => {
    const stripe = client('pk_update_fail');
    native.updateEmbeddedPaymentElement.mockImplementation(
      async (intent: { confirmSurfaceId: string }) => {
        DeviceEventEmitter.emit('embeddedPaymentElementLoadingFailed', {
          message: 'update failed',
          confirmSurfaceId: intent.confirmSurfaceId,
          failureKind: 'update',
        });
        return null;
      }
    );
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

  it('sends only the Android hook whose surface failed to error', async () => {
    Platform.OS = 'android';
    const clientA = client('pk_android_a');
    const clientB = client('pk_android_b');
    const first = renderHook(() =>
      useEmbeddedPaymentElement({
        client: clientA,
        getConfiguration: async () => ready,
      })
    );
    const second = renderHook(() =>
      useEmbeddedPaymentElement({
        client: clientB,
        getConfiguration: async () => ready,
      })
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(first.result.current.status).toBe('ready');
    expect(second.result.current.status).toBe('ready');
    const firstSurface = embeddedPaymentElementViewProps(first.result.current)
      ?.configuration.confirmSurfaceId;
    await act(async () => {
      DeviceEventEmitter.emit('embeddedPaymentElementLoadingFailed', {
        message: 'first failed',
        confirmSurfaceId: firstSurface,
        failureKind: 'configure',
      });
    });
    expect(first.result.current.status).toBe('error');
    expect(first.result.current.error?.message).toBe('first failed');
    expect(second.result.current.status).toBe('ready');
    expect(second.result.current.error).toBeNull();
    expect(second.result.current.controller?.status).toBe('ready');
  });

  it('keeps a ready iOS hook when a second hook fails to create', async () => {
    const clientA = client('pk_ios_a');
    const clientB = client('pk_ios_b');
    const first = renderHook(() =>
      useEmbeddedPaymentElement({
        client: clientA,
        getConfiguration: async () => ready,
      })
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(first.result.current.status).toBe('ready');
    native.createEmbeddedPaymentElement.mockImplementationOnce(
      async (_intent, configuration: { confirmSurfaceId: string }) => {
        DeviceEventEmitter.emit('embeddedPaymentElementLoadingFailed', {
          message: 'second failed',
          confirmSurfaceId: configuration.confirmSurfaceId,
          failureKind: 'configure',
        });
        return null;
      }
    );
    const second = renderHook(() =>
      useEmbeddedPaymentElement({
        client: clientB,
        getConfiguration: async () => ready,
      })
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(second.result.current.status).toBe('error');
    expect(second.result.current.error?.message).toBe('second failed');
    expect(first.result.current.status).toBe('ready');
    expect(first.result.current.error).toBeNull();
    expect(first.result.current.controller?.status).toBe('ready');
  });

  it('keeps the hook ready when an Android update reports failure', async () => {
    Platform.OS = 'android';
    const stripe = client('pk_android_update');
    const { result } = renderHook(() =>
      useEmbeddedPaymentElement({
        client: stripe,
        getConfiguration: async () => ready,
      })
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    const view = { confirm: jest.fn(), update: jest.fn(), clear: jest.fn() };
    attachEmbeddedPaymentElementView(result.current, view);
    const confirmSurfaceId = embeddedPaymentElementViewProps(result.current)
      ?.configuration.confirmSurfaceId;
    let updating: Promise<unknown> = Promise.resolve();
    act(() => {
      updating = result.current.update({
        mode: {
          type: 'payment',
          amount: 6,
          currencyCode: 'USD',
          captureMethod: 'Automatic',
        },
      });
    });
    await act(async () => {
      DeviceEventEmitter.emit('embeddedPaymentElementLoadingFailed', {
        message: 'Stripe has not been initialized.',
        confirmSurfaceId,
        failureKind: 'update',
      });
      DeviceEventEmitter.emit('embeddedPaymentElementUpdateComplete', {
        status: 'failed',
        confirmSurfaceId,
        updateRequestId: JSON.parse(view.update.mock.calls[0][0])
          .updateRequestId,
      });
      await expect(updating).resolves.toBe('failed');
    });
    expect(result.current.status).toBe('ready');
    expect(result.current.error).toBeNull();
  });

  it('sends the Android hook to error on a configure failure for its surface', async () => {
    Platform.OS = 'android';
    const stripe = client('pk_android_configure');
    const { result } = renderHook(() =>
      useEmbeddedPaymentElement({
        client: stripe,
        getConfiguration: async () => ready,
      })
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    const confirmSurfaceId = embeddedPaymentElementViewProps(result.current)
      ?.configuration.confirmSurfaceId;
    await act(async () => {
      DeviceEventEmitter.emit('embeddedPaymentElementLoadingFailed', {
        message: 'configure failed',
        confirmSurfaceId,
        failureKind: 'configure',
      });
    });
    expect(result.current.status).toBe('error');
    expect(result.current.error?.message).toBe('configure failed');
    expect(result.current.controller).toBeNull();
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
        confirmSurfaceId: (
          native.createEmbeddedPaymentElement.mock.calls[0]?.[1] as {
            confirmSurfaceId?: string;
          }
        ).confirmSurfaceId,
        failureKind: 'configure',
      });
      DeviceEventEmitter.emit('embeddedPaymentElementDidUpdatePaymentOption', {
        paymentOption: { label: 'Card', image: 'img' },
      });
    });
    expect(result.current.status).toBe('idle');
    expect(result.current.paymentOption).toBeUndefined();
  });

  it('drops a configuration that resolves after unmount or a newer load', async () => {
    const stripe = client('pk_unmount');
    let resolveConfiguration: (
      value: CreateEmbeddedPaymentElementOptions
    ) => void = () => undefined;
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
      resolveConfiguration(ready);
      await nextMacrotask();
    });
    expect(native.createEmbeddedPaymentElement).not.toHaveBeenCalled();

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
    expect(native.createEmbeddedPaymentElement).toHaveBeenCalledTimes(1);
    await act(async () => {
      DeviceEventEmitter.emit('onConfirmHandlerCallback', {
        confirmSurfaceId: createSurface(0),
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
    await act(async () => {
      configs[0]?.({
        ...ready,
        intent: { ...ready.intent, onConfirm: olderConfirm },
      });
      await nextMacrotask();
    });
    await waitFor(() =>
      expect(native.createEmbeddedPaymentElement).toHaveBeenCalledTimes(1)
    );
    let reloaded: Promise<void> = Promise.resolve();
    act(() => {
      reloaded = result.current.reload();
    });
    expect(configs).toHaveLength(2);
    await act(async () => {
      configs[1]?.({
        ...ready,
        intent: { ...ready.intent, onConfirm: newerConfirm },
      });
      await nextMacrotask();
    });
    await waitFor(() =>
      expect(native.createEmbeddedPaymentElement).toHaveBeenCalledTimes(2)
    );
    // The older create loses on the iOS create generation and returns through the hook catch.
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

  it('keeps the ready element when an older configuration resolves after reload', async () => {
    const stripe = client('pk_stale_configuration');
    const pending: Array<(value: CreateEmbeddedPaymentElementOptions) => void> =
      [];
    const staleConfirm = jest.fn(async () => ({
      clientSecret: 'pi_stale_secret',
    }));
    const liveConfirm = jest.fn(async () => ({
      clientSecret: 'pi_live_secret',
    }));
    const { result } = renderHook(() =>
      useEmbeddedPaymentElement({
        client: stripe,
        getConfiguration: () =>
          new Promise((resolve) => {
            pending.push(resolve);
          }),
      })
    );
    act(() => {
      void result.current.reload();
    });
    expect(pending).toHaveLength(2);
    expect(native.createEmbeddedPaymentElement).not.toHaveBeenCalled();
    await act(async () => {
      pending[1]?.({
        ...ready,
        intent: { ...ready.intent, onConfirm: liveConfirm },
      });
      await nextMacrotask();
    });
    await waitFor(() =>
      expect(native.createEmbeddedPaymentElement).toHaveBeenCalledTimes(1)
    );
    await waitFor(() => expect(result.current.status).toBe('ready'));
    const liveSurface = createSurface(0);

    await act(async () => {
      pending[0]?.({
        ...ready,
        intent: { ...ready.intent, onConfirm: staleConfirm },
      });
      await nextMacrotask();
    });
    expect(native.createEmbeddedPaymentElement).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe('ready');
    expect(result.current.error).toBeNull();
    await act(async () => {
      DeviceEventEmitter.emit('onConfirmHandlerCallback', {
        confirmSurfaceId: liveSurface,
        confirmRequestId: 'req-live',
        paymentMethod: { id: 'pm_live' },
        shouldSavePaymentMethod: false,
      });
      await nextMacrotask();
    });
    expect(staleConfirm).not.toHaveBeenCalled();
    expect(liveConfirm).toHaveBeenCalledTimes(1);
    expect(liveConfirm).toHaveBeenCalledWith({
      type: 'paymentMethod',
      paymentMethod: { id: 'pm_live' },
      shouldSavePaymentMethod: false,
    });
    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      confirmRequestId: 'req-live',
      clientSecret: 'pi_live_secret',
    });
    await act(async () => {
      await expect(result.current.confirm()).resolves.toEqual({
        status: 'completed',
      });
    });
    expect(native.confirmEmbeddedPaymentElement).toHaveBeenCalledWith(
      -1,
      liveSurface
    );
  });

  it('drops an older element that finishes create after reload but before the newer configuration', async () => {
    const stripe = client('pk_older_create');
    const pending: Array<(value: CreateEmbeddedPaymentElementOptions) => void> =
      [];
    const creates: Array<(value: null) => void> = [];
    native.createEmbeddedPaymentElement.mockImplementation(
      () =>
        new Promise((resolve) => {
          creates.push(resolve);
        })
    );
    const staleConfirm = jest.fn(async () => ({
      clientSecret: 'pi_stale_secret',
    }));
    const liveConfirm = jest.fn(async () => ({
      clientSecret: 'pi_live_secret',
    }));
    const { result } = renderHook(() =>
      useEmbeddedPaymentElement({
        client: stripe,
        getConfiguration: () =>
          new Promise((resolve) => {
            pending.push(resolve);
          }),
      })
    );
    await act(async () => {
      pending[0]?.({
        ...ready,
        intent: { ...ready.intent, onConfirm: staleConfirm },
      });
      await nextMacrotask();
    });
    await waitFor(() =>
      expect(native.createEmbeddedPaymentElement).toHaveBeenCalledTimes(1)
    );
    let reloaded: Promise<void> = Promise.resolve();
    act(() => {
      reloaded = result.current.reload();
    });
    expect(pending).toHaveLength(2);

    await act(async () => {
      creates[0]?.(null);
      await nextMacrotask();
    });
    expect(result.current.controller).toBeNull();
    expect(result.current.status).toBe('loading');
    expect(result.current.error).toBeNull();
    native.intentCreationCallback.mockClear();
    await act(async () => {
      DeviceEventEmitter.emit('onConfirmHandlerCallback', {
        confirmSurfaceId: createSurface(0),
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
        message: 'This Embedded Payment Element is no longer active.',
        localizedMessage: 'This Embedded Payment Element is no longer active.',
      },
    });

    await act(async () => {
      pending[1]?.({
        ...ready,
        intent: { ...ready.intent, onConfirm: liveConfirm },
      });
      await nextMacrotask();
    });
    await waitFor(() =>
      expect(native.createEmbeddedPaymentElement).toHaveBeenCalledTimes(2)
    );
    await act(async () => {
      creates[1]?.(null);
      await nextMacrotask();
    });
    await act(async () => {
      await reloaded;
    });
    expect(result.current.status).toBe('ready');
    native.intentCreationCallback.mockClear();
    await act(async () => {
      DeviceEventEmitter.emit('onConfirmHandlerCallback', {
        confirmSurfaceId: createSurface(1),
        confirmRequestId: 'req-live',
        paymentMethod: { id: 'pm_live' },
        shouldSavePaymentMethod: false,
      });
      await nextMacrotask();
    });
    expect(staleConfirm).not.toHaveBeenCalled();
    expect(liveConfirm).toHaveBeenCalledTimes(1);
    expect(native.intentCreationCallback).toHaveBeenCalledTimes(1);
    expect(native.intentCreationCallback).toHaveBeenCalledWith({
      confirmRequestId: 'req-live',
      clientSecret: 'pi_live_secret',
    });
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

  it('ignores a load failure for the replaced element while a reload is loading', async () => {
    const stripe = client('pk_reload_stale_failure');
    const getConfiguration = jest
      .fn()
      .mockResolvedValueOnce(ready)
      .mockImplementationOnce(() => new Promise(() => undefined));
    const { result } = renderHook(() =>
      useEmbeddedPaymentElement({ client: stripe, getConfiguration })
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    const replacedSurface = createSurface(0);
    act(() => {
      void result.current.reload();
    });
    expect(result.current.status).toBe('loading');
    await act(async () => {
      DeviceEventEmitter.emit('embeddedPaymentElementLoadingFailed', {
        message: 'replaced element failed',
        confirmSurfaceId: replacedSurface,
        failureKind: 'configure',
      });
    });
    expect(result.current.status).toBe('loading');
    expect(result.current.error).toBeNull();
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

  it('records every render across ready, disabled, enabled, and a client swap', async () => {
    const stripe = client('pk_render_a');
    const next = client('pk_render_b');
    const frames: Array<{
      status: string;
      stripe: StripeClient;
      controller: { status: string } | null;
      live: boolean;
      nativeClient: unknown;
    }> = [];
    const { result, rerender } = renderHook(
      (props: { enabled: boolean; stripe: StripeClient }) => {
        const element = useEmbeddedPaymentElement({
          client: props.stripe,
          enabled: props.enabled,
          getConfiguration: async () => ready,
        });
        frames.push({
          status: element.status,
          stripe: props.stripe,
          controller: element.controller,
          live:
            element.controller != null &&
            element.controller.status !== 'destroyed',
          nativeClient:
            native.createEmbeddedPaymentElement.mock.calls[
              native.createEmbeddedPaymentElement.mock.calls.length - 1
            ]?.[2],
        });
        return element;
      },
      { initialProps: { enabled: true, stripe } }
    );
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    const confirm = result.current.confirm;
    rerender({ enabled: false, stripe });
    expect(result.current.status).toBe('idle');
    expect(result.current.controller).toBeNull();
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
    expect(result.current.confirm).toBe(confirm);
    for (const frame of frames) {
      if (frame.status !== 'ready') {
        continue;
      }
      expect(frame.live).toBe(true);
      expect(frame.nativeClient).toEqual(resolveClientArgs(frame.stripe));
    }
  });

  it('does not mark the reloaded element ready when confirm settles late', async () => {
    const stripe = client('pk_late_confirm');
    let resolveReload: (
      value: CreateEmbeddedPaymentElementOptions
    ) => void = () => undefined;
    const getConfiguration = jest.fn();
    getConfiguration.mockImplementationOnce(async () => ready);
    getConfiguration.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveReload = resolve;
        })
    );
    const { result } = renderHook(() =>
      useEmbeddedPaymentElement({ client: stripe, getConfiguration })
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    await act(async () => {
      DeviceEventEmitter.emit('embeddedPaymentElementDidUpdatePaymentOption', {
        paymentOption: { label: 'Card', image: 'img' },
      });
    });
    expect(result.current.paymentOption).toEqual({
      label: 'Card',
      image: 'img',
    });

    let releaseConfirm: (value: object) => void = () => undefined;
    native.confirmEmbeddedPaymentElement.mockImplementationOnce(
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
      void result.current.reload();
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('loading');
    expect(result.current.paymentOption).toBeUndefined();

    await act(async () => {
      releaseConfirm({ status: 'completed' });
      await confirming;
    });
    await expect(confirming).resolves.toEqual({ status: 'completed' });
    expect(result.current.status).toBe('loading');
    expect(result.current.paymentOption).toBeUndefined();

    await act(async () => {
      resolveReload(ready);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    expect(result.current.paymentOption).toBeUndefined();
  });

  it('does not record a confirm failure that settles after reload', async () => {
    const stripe = client('pk_late_confirm_error');
    let resolveReload: (
      value: CreateEmbeddedPaymentElementOptions
    ) => void = () => undefined;
    const getConfiguration = jest.fn();
    getConfiguration.mockImplementationOnce(async () => ready);
    getConfiguration.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveReload = resolve;
        })
    );
    const { result } = renderHook(() =>
      useEmbeddedPaymentElement({ client: stripe, getConfiguration })
    );
    await act(async () => {
      await Promise.resolve();
    });
    let rejectConfirm: (reason: Error) => void = () => undefined;
    native.confirmEmbeddedPaymentElement.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectConfirm = reject;
        })
    );
    let confirming: Promise<unknown> = Promise.resolve();
    act(() => {
      confirming = result.current.confirm();
    });
    act(() => {
      void result.current.reload();
    });
    await act(async () => {
      await Promise.resolve();
    });
    await act(async () => {
      rejectConfirm(new Error('late failure'));
      await expect(confirming).rejects.toThrow('late failure');
    });
    expect(result.current.status).toBe('loading');
    expect(result.current.error).toBeNull();
    expect(result.current.paymentOption).toBeUndefined();
    await act(async () => {
      resolveReload(ready);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    expect(result.current.error).toBeNull();
  });
});
