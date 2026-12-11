import { Platform, TurboModuleRegistry } from 'react-native';
import { act, renderHook } from '@testing-library/react-native';
import {
  FailedError,
  createStripeClient,
  resolveClientArgs,
  useStripeClient,
  type StripeClient,
} from '@stripe/react-native-core';
import {
  PlatformPay,
  useCreatePlatformPayPaymentMethod,
  usePlatformPay,
} from '../src';
import type { CreatePlatformPayOptions, PlatformPayController } from '../src';
import * as platformPayModule from '../src/platformPay';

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
  isPlatformPaySupported: jest.fn(),
  createPlatformPayPaymentMethod: jest.fn(),
  confirmPayment: jest.fn(),
  updatePlatformPaySheet: jest.fn(),
  dismissPlatformPay: jest.fn(),
  openApplePaySetup: jest.fn(),
  addListener: jest.fn(),
  removeListeners: jest.fn(),
};

const ready: CreatePlatformPayOptions = {
  intent: {
    mode: {
      type: 'payment',
      amount: 1099,
      currencyCode: 'USD',
      captureMethod: 'Automatic',
    },
    onConfirm: async () => ({ clientSecret: 'pi_intent_secret' }),
  },
  googlePay: {
    testEnv: true,
    merchantCountryCode: 'US',
    currencyCode: 'USD',
  },
};

function client(publishableKey: string): StripeClient {
  return createStripeClient({ publishableKey });
}

beforeEach(() => {
  Platform.OS = 'android';
  contextClient.mockReset();
  contextClient.mockReturnValue(null);
  Object.values(native).forEach((method) => method.mockReset());
  native.isPlatformPaySupported.mockResolvedValue(true);
  native.confirmPayment.mockResolvedValue({ paymentIntent: { id: 'pi' } });
  native.createPlatformPayPaymentMethod.mockResolvedValue({
    paymentMethod: { id: 'pm_wallet' },
  });
  native.updatePlatformPaySheet.mockResolvedValue([]);
  native.dismissPlatformPay.mockResolvedValue(true);
  native.openApplePaySetup.mockResolvedValue([]);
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

describe('usePlatformPay', () => {
  it('stays idle until enabled and then loads the provider client', async () => {
    const stripe = client('pk_context');
    contextClient.mockReturnValue(stripe);
    const getConfiguration = jest.fn(async () => ready);
    const { result, rerender } = renderHook(
      (props: { enabled: boolean }) =>
        usePlatformPay({ enabled: props.enabled, getConfiguration }),
      { initialProps: { enabled: false } }
    );
    expect(result.current.status).toBe('idle');
    expect(result.current.supported).toBeNull();
    expect(result.current.error).toBeNull();
    expect(result.current.controller).toBeNull();
    expect(getConfiguration).not.toHaveBeenCalled();
    await expect(result.current.present()).rejects.toMatchObject({
      message: 'Platform Pay is disabled.',
    });
    await expect(result.current.update({})).rejects.toMatchObject({
      message: 'Platform Pay is disabled.',
    });
    await expect(result.current.dismiss()).rejects.toMatchObject({
      message: 'Platform Pay is disabled.',
    });
    await expect(result.current.openSetup()).rejects.toMatchObject({
      message: 'Platform Pay is disabled.',
    });
    await expect(result.current.reload()).rejects.toMatchObject({
      message: 'Platform Pay is disabled.',
    });

    rerender({ enabled: true });
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    expect(result.current.supported).toBe(true);
    expect(result.current.error).toBeNull();
    expect(native.isPlatformPaySupported).toHaveBeenCalledWith({
      googlePay: { testEnv: true },
    });
    expect(getConfiguration).toHaveBeenCalledTimes(1);
    const settled = result.current;
    rerender({ enabled: true });
    await act(async () => {
      await Promise.resolve();
    });
    expect(getConfiguration).toHaveBeenCalledTimes(1);
    expect(result.current).toBe(settled);
  });

  it('prefers the client passed to the hook and reports an unsupported device', async () => {
    const context = client('pk_context');
    const explicit = client('pk_explicit');
    contextClient.mockReturnValue(context);
    native.isPlatformPaySupported.mockResolvedValue(false);
    const { result } = renderHook(() =>
      usePlatformPay({
        client: explicit,
        getConfiguration: async () => ready,
      })
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    expect(result.current.supported).toBe(false);
    await act(async () => {
      await result.current.present();
    });
    expect(native.createPlatformPayPaymentMethod).toHaveBeenCalledWith(
      expect.anything(),
      false,
      resolveClientArgs(explicit)
    );
  });

  it('presents, updates, dismisses, opens setup, and keeps ready after a failed result', async () => {
    const stripe = client('pk_present');
    const { result } = renderHook(() =>
      usePlatformPay({ client: stripe, getConfiguration: async () => ready })
    );
    await act(async () => {
      await Promise.resolve();
    });
    let release: (value: unknown) => void = () => undefined;
    const started = new Promise<void>((resolve) => {
      native.createPlatformPayPaymentMethod.mockImplementation(
        () =>
          new Promise((done) => {
            release = done;
            resolve();
          })
      );
    });
    let pending: Promise<unknown> = Promise.resolve();
    act(() => {
      pending = result.current.present({
        googlePay: { testEnv: false },
      });
    });
    await act(async () => {
      await started;
    });
    expect(result.current.status).toBe('presenting');
    expect(result.current.supported).toBe(true);
    await act(async () => {
      release({ error: { code: 'Failed', message: 'Card declined' } });
      await pending;
    });
    expect(result.current.status).toBe('ready');
    expect(result.current.error).toBeNull();
    await expect(pending).resolves.toEqual({
      status: 'failed',
      error: expect.objectContaining({ message: 'Card declined' }),
    });
    expect(native.createPlatformPayPaymentMethod).toHaveBeenCalledWith(
      {
        googlePay: {
          testEnv: false,
          merchantCountryCode: 'US',
          currencyCode: 'USD',
          amount: 1099,
        },
      },
      false,
      resolveClientArgs(stripe)
    );

    await act(async () => {
      await expect(result.current.update({})).resolves.toBeUndefined();
      await expect(result.current.dismiss()).resolves.toBeUndefined();
      await expect(result.current.openSetup()).resolves.toBeUndefined();
    });
    expect(native.updatePlatformPaySheet).not.toHaveBeenCalled();

    Platform.OS = 'ios';
    await act(async () => {
      result.current.reload();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    await act(async () => {
      await result.current.dismiss();
      await result.current.openSetup();
      await result.current.update({
        cartItems: [
          {
            paymentType: PlatformPay.PaymentType.Immediate,
            label: 'Example',
            amount: '1.00',
          },
        ] as PlatformPay.CartSummaryItem[],
      });
    });
    expect(native.dismissPlatformPay).toHaveBeenCalledWith();
    expect(native.openApplePaySetup).toHaveBeenCalledWith();
    expect(native.updatePlatformPaySheet).toHaveBeenCalledWith(
      [{ paymentType: 'Immediate', label: 'Example', amount: '1.00' }],
      [],
      []
    );
  });

  it('presents an intent configuration through the PaymentMethod and onConfirm secret', async () => {
    const stripe = client('pk_intent');
    const onConfirm = jest.fn(async () => ({
      clientSecret: 'pi_deferred_secret',
    }));
    const { result } = renderHook(() =>
      usePlatformPay({
        client: stripe,
        getConfiguration: async () => ({
          intent: {
            mode: {
              type: 'payment',
              amount: 1099,
              currencyCode: 'USD',
              captureMethod: 'Automatic',
            },
            onConfirm,
          },
          googlePay: {
            testEnv: true,
            merchantCountryCode: 'US',
            currencyCode: 'USD',
          },
        }),
      })
    );
    await act(async () => {
      await Promise.resolve();
    });
    native.confirmPayment.mockResolvedValue({ paymentIntent: { id: 'pi' } });
    await act(async () => {
      await expect(result.current.present()).resolves.toEqual({
        status: 'completed',
      });
    });
    expect(native.createPlatformPayPaymentMethod).toHaveBeenCalledWith(
      {
        googlePay: {
          testEnv: true,
          merchantCountryCode: 'US',
          currencyCode: 'USD',
          amount: 1099,
        },
      },
      false,
      resolveClientArgs(stripe)
    );
    expect(onConfirm).toHaveBeenCalledWith({
      type: 'paymentMethod',
      paymentMethod: { id: 'pm_wallet' },
      shouldSavePaymentMethod: false,
    });
    expect(native.confirmPayment).toHaveBeenCalledWith(
      'pi_deferred_secret',
      {
        paymentMethodType: 'Card',
        paymentMethodData: { paymentMethodId: 'pm_wallet' },
      },
      {},
      resolveClientArgs(stripe)
    );
    expect(
      native.createPlatformPayPaymentMethod.mock.invocationCallOrder[0]
    ).toBeLessThan(native.confirmPayment.mock.invocationCallOrder[0] ?? 0);
  });

  it('updates and dismisses while the sheet is presenting', async () => {
    const stripe = client('pk_presenting_update');
    const { result } = renderHook(() =>
      usePlatformPay({ client: stripe, getConfiguration: async () => ready })
    );
    await act(async () => {
      await Promise.resolve();
    });
    let release: (value: unknown) => void = () => undefined;
    const started = new Promise<void>((resolve) => {
      native.createPlatformPayPaymentMethod.mockImplementation(
        () =>
          new Promise((done) => {
            release = done;
            resolve();
          })
      );
    });
    let pending: Promise<unknown> = Promise.resolve();
    act(() => {
      pending = result.current.present();
    });
    await act(async () => {
      await started;
    });
    expect(result.current.status).toBe('presenting');

    await act(async () => {
      await expect(result.current.update({})).resolves.toBeUndefined();
      await expect(result.current.dismiss()).resolves.toBeUndefined();
    });
    expect(native.updatePlatformPaySheet).not.toHaveBeenCalled();
    expect(native.dismissPlatformPay).not.toHaveBeenCalled();
    expect(result.current.status).toBe('presenting');

    Platform.OS = 'ios';
    const cartItem = {
      paymentType: PlatformPay.PaymentType.Immediate,
      label: 'Example',
      amount: '1.00',
    };
    await act(async () => {
      await result.current.update({
        cartItems: [cartItem] as PlatformPay.CartSummaryItem[],
      });
      await result.current.dismiss();
    });
    expect(native.updatePlatformPaySheet).toHaveBeenCalledWith(
      [cartItem],
      [],
      []
    );
    expect(native.dismissPlatformPay).toHaveBeenCalledWith();

    await act(async () => {
      release({ paymentMethod: { id: 'pm_wallet' } });
      await pending;
    });
    expect(result.current.status).toBe('ready');
  });

  it('records a present failure and rejects present before the sheet is ready', async () => {
    const stripe = client('pk_error_present');
    let releaseConfig: (value: CreatePlatformPayOptions) => void = () =>
      undefined;
    const { result } = renderHook(() =>
      usePlatformPay({
        client: stripe,
        getConfiguration: () =>
          new Promise((resolve) => {
            releaseConfig = resolve;
          }),
      })
    );
    expect(result.current.status).toBe('loading');
    expect(result.current.supported).toBeNull();
    await expect(result.current.present()).rejects.toMatchObject({
      message: 'Platform Pay is not ready.',
    });
    await act(async () => {
      releaseConfig(ready);
      await Promise.resolve();
    });
    await act(async () => {
      await result.current.controller?.destroy();
      await expect(result.current.present()).rejects.toMatchObject({
        message: 'This Platform Pay has been destroyed.',
      });
    });
    expect(result.current.status).toBe('error');
    expect(result.current.error).toMatchObject({
      message: 'This Platform Pay has been destroyed.',
    });
    expect(result.current.supported).toBeNull();
    await expect(result.current.present()).rejects.toMatchObject({
      message: 'Platform Pay is not ready.',
    });
  });

  it('stores a configuration error and a support error, and hides them while disabled', async () => {
    const stripe = client('pk_config');
    const { result, rerender } = renderHook(
      (props: { enabled: boolean; fail: 'config' | 'support' | 'string' }) =>
        usePlatformPay({
          client: stripe,
          enabled: props.enabled,
          getConfiguration: async () => {
            if (props.fail === 'string') {
              throw 'nope';
            }
            if (props.fail === 'config') {
              throw new FailedError(
                'Platform Pay requires applePay or googlePay.'
              );
            }
            return ready;
          },
        }),
      { initialProps: { enabled: true, fail: 'config' as const } }
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('error');
    expect(result.current.error).toMatchObject({
      message: 'Platform Pay requires applePay or googlePay.',
    });
    expect(result.current.controller).toBeNull();

    rerender({ enabled: false, fail: 'config' });
    expect(result.current.status).toBe('idle');
    expect(result.current.error).toBeNull();
    expect(result.current.supported).toBeNull();
    expect(result.current.controller).toBeNull();

    native.isPlatformPaySupported.mockRejectedValue(new Error('Play services'));
    rerender({ enabled: true, fail: 'support' });
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('error');
    expect(result.current.error).toMatchObject({ message: 'Play services' });
    expect(result.current.controller).toBeNull();

    rerender({ enabled: true, fail: 'string' });
    let reloaded: Promise<void> = Promise.resolve();
    await act(async () => {
      reloaded = result.current.reload();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    await reloaded;
    expect(result.current.status).toBe('error');
    expect(result.current.error).toMatchObject({
      message: 'The operation failed',
    });
  });

  it('requires a client and ignores a load that finishes after unmount or reload', async () => {
    const { result } = renderHook(() =>
      usePlatformPay({ getConfiguration: async () => ready })
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('error');
    expect(result.current.error).toMatchObject({
      message:
        'usePlatformPay requires a StripeClient. Pass { client } or mount StripeClientProvider.',
    });

    const stripe = client('pk_unmount');
    let releaseConfig: (value: CreatePlatformPayOptions) => void = () =>
      undefined;
    const pending = renderHook(() =>
      usePlatformPay({
        client: stripe,
        getConfiguration: () =>
          new Promise((resolve) => {
            releaseConfig = resolve;
          }),
      })
    );
    pending.unmount();
    await act(async () => {
      releaseConfig(ready);
      await Promise.resolve();
    });
    expect(native.isPlatformPaySupported).not.toHaveBeenCalled();

    const originalCreate = platformPayModule.createPlatformPay;
    const createdControllers: PlatformPayController[] = [];
    jest
      .spyOn(platformPayModule, 'createPlatformPay')
      .mockImplementation(async (stripeClient, options) => {
        const controller = await originalCreate(stripeClient, options);
        jest.spyOn(controller, 'destroy');
        createdControllers.push(controller);
        return controller;
      });

    let releaseSupport: (value: boolean) => void = () => undefined;
    native.isPlatformPaySupported.mockImplementation(
      () =>
        new Promise((resolve) => {
          releaseSupport = resolve;
        })
    );
    const support = renderHook(() =>
      usePlatformPay({
        client: stripe,
        getConfiguration: async () => ready,
      })
    );
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(createdControllers).toHaveLength(1);
    const inFlight = createdControllers[0] as PlatformPayController;
    expect(inFlight.destroy).not.toHaveBeenCalled();
    expect(support.result.current.controller).toBeNull();
    support.unmount();
    await act(async () => {
      releaseSupport(true);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(inFlight.destroy).toHaveBeenCalledTimes(1);
    expect(support.result.current.controller).toBeNull();

    native.isPlatformPaySupported.mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          releaseSupport = () => reject(new Error('late'));
        })
    );
    const failing = renderHook(() =>
      usePlatformPay({
        client: stripe,
        getConfiguration: async () => ready,
      })
    );
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(createdControllers).toHaveLength(2);
    const failingController = createdControllers[1] as PlatformPayController;
    expect(failingController.destroy).not.toHaveBeenCalled();
    expect(failing.result.current.controller).toBeNull();
    failing.unmount();
    await act(async () => {
      releaseSupport(false);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(failingController.destroy).toHaveBeenCalledTimes(1);
    expect(failing.result.current.controller).toBeNull();
  });

  it('destroys the controller from a load that loses a race with reload', async () => {
    const stripe = client('pk_reload');
    const resolvers: Array<(value: CreatePlatformPayOptions) => void> = [];
    const { result } = renderHook(() =>
      usePlatformPay({
        client: stripe,
        getConfiguration: () =>
          new Promise((resolve) => {
            resolvers.push(resolve);
          }),
      })
    );
    expect(result.current.status).toBe('loading');
    let reloaded: Promise<void> = Promise.resolve();
    act(() => {
      reloaded = result.current.reload();
    });
    expect(resolvers).toHaveLength(2);
    await act(async () => {
      resolvers[0](ready);
      await Promise.resolve();
    });
    expect(result.current.status).toBe('loading');
    await act(async () => {
      resolvers[1](ready);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    await reloaded;
    expect(result.current.status).toBe('ready');
    expect(native.isPlatformPaySupported).toHaveBeenCalledTimes(1);
    const first = result.current.controller;
    expect(first?.status).toBe('ready');
    act(() => {
      result.current.reload();
    });
    expect(first?.status).toBe('destroyed');
  });

  it('destroys a controller when support fails', async () => {
    const stripe = client('pk_support_destroy');
    const originalCreate = platformPayModule.createPlatformPay;
    const createdControllers: PlatformPayController[] = [];
    jest
      .spyOn(platformPayModule, 'createPlatformPay')
      .mockImplementation(async (stripeClient, options) => {
        const controller = await originalCreate(stripeClient, options);
        jest.spyOn(controller, 'destroy');
        createdControllers.push(controller);
        return controller;
      });
    let releaseSupport: (value: boolean) => void = () => undefined;
    native.isPlatformPaySupported.mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          releaseSupport = () => reject(new Error('Play services'));
        })
    );
    const { result } = renderHook(() =>
      usePlatformPay({ client: stripe, getConfiguration: async () => ready })
    );
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.status).toBe('loading');
    expect(createdControllers).toHaveLength(1);
    const failed = createdControllers[0] as PlatformPayController;
    expect(failed.destroy).not.toHaveBeenCalled();
    await act(async () => {
      releaseSupport(false);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(failed.destroy).toHaveBeenCalledTimes(1);
    expect(failed.status).toBe('destroyed');
    expect(result.current.status).toBe('error');
    expect(result.current.error).toMatchObject({ message: 'Play services' });
    expect(result.current.controller).toBeNull();
  });

  it('does not mark the reloaded hook ready when present settles late', async () => {
    const stripe = client('pk_late_present');
    let resolveReload: (value: CreatePlatformPayOptions) => void = () =>
      undefined;
    const getConfiguration = jest.fn();
    getConfiguration.mockImplementationOnce(async () => ready);
    getConfiguration.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveReload = resolve;
        })
    );
    const { result } = renderHook(() =>
      usePlatformPay({ client: stripe, getConfiguration })
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');

    let releasePresent: (value: unknown) => void = () => undefined;
    native.createPlatformPayPaymentMethod.mockImplementationOnce(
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
      void result.current.reload();
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('loading');
    expect(result.current.supported).toBeNull();

    await act(async () => {
      releasePresent({ paymentMethod: { id: 'pm_late' } });
      await presented;
    });
    await expect(presented).resolves.toEqual({ status: 'completed' });
    expect(result.current.status).toBe('loading');
    expect(result.current.supported).toBeNull();

    await act(async () => {
      resolveReload(ready);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    expect(result.current.supported).toBe(true);
  });

  it('does not record a present failure that settles after reload', async () => {
    const stripe = client('pk_late_present_error');
    let resolveReload: (value: CreatePlatformPayOptions) => void = () =>
      undefined;
    const getConfiguration = jest.fn();
    getConfiguration.mockImplementationOnce(async () => ready);
    getConfiguration.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveReload = resolve;
        })
    );
    const { result } = renderHook(() =>
      usePlatformPay({ client: stripe, getConfiguration })
    );
    await act(async () => {
      await Promise.resolve();
    });
    const controller = result.current.controller;
    if (controller == null) {
      throw new Error('expected a controller');
    }
    let rejectPresent: (reason: Error) => void = () => undefined;
    jest.spyOn(controller, 'present').mockImplementation(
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
      void result.current.reload();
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
    await act(async () => {
      resolveReload(ready);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    expect(result.current.error).toBeNull();
  });
});

describe('useCreatePlatformPayPaymentMethod', () => {
  it('returns the PaymentMethod and records a cancel on the hook', async () => {
    const stripe = client('pk_pm');
    native.createPlatformPayPaymentMethod.mockResolvedValueOnce({
      paymentMethod: { id: 'pm_wallet' },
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
        result.current.createPlatformPayPaymentMethod({
          googlePay: {
            testEnv: true,
            merchantCountryCode: 'US',
            currencyCode: 'USD',
          },
        })
      ).resolves.toEqual({
        paymentMethod: { id: 'pm_wallet' },
        shippingContact: {
          name: { givenName: 'Ada' },
          postalAddress: { postalCode: '94111' },
        },
      });
    });
    expect(result.current.status).toBe('idle');
    expect(result.current.error).toBeNull();
    expect(native.createPlatformPayPaymentMethod).toHaveBeenCalledWith(
      {
        googlePay: {
          testEnv: true,
          merchantCountryCode: 'US',
          currencyCode: 'USD',
        },
      },
      false,
      resolveClientArgs(stripe)
    );

    native.createPlatformPayPaymentMethod.mockResolvedValueOnce({
      error: { code: 'Canceled', message: 'Google Pay has been canceled' },
    });
    await act(async () => {
      await expect(
        result.current.createPlatformPayPaymentMethod({
          googlePay: {
            testEnv: true,
            merchantCountryCode: 'US',
            currencyCode: 'USD',
          },
        })
      ).rejects.toMatchObject({
        code: 'Canceled',
        message: 'Google Pay has been canceled',
      });
    });
    expect(result.current.status).toBe('error');
    expect(result.current.error).toMatchObject({
      message: 'Google Pay has been canceled',
    });
  });

  it('throws FailedError when no client is available', async () => {
    const { result } = renderHook(() => useCreatePlatformPayPaymentMethod());
    let caught: unknown;
    await act(async () => {
      try {
        await result.current.createPlatformPayPaymentMethod({
          googlePay: {
            testEnv: true,
            merchantCountryCode: 'US',
            currencyCode: 'USD',
          },
        });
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
  });

  it('records every render across ready, disabled, enabled, and a client swap', async () => {
    const stripe = client('pk_render_a');
    const next = client('pk_render_b');
    const frames: Array<{
      status: string;
      stripe: StripeClient;
      controller: PlatformPayController | null;
      live: boolean;
    }> = [];
    const { result, rerender } = renderHook(
      (props: { enabled: boolean; stripe: StripeClient }) => {
        const pay = usePlatformPay({
          client: props.stripe,
          enabled: props.enabled,
          getConfiguration: async () => ready,
        });
        frames.push({
          status: pay.status,
          stripe: props.stripe,
          controller: pay.controller,
          live: pay.controller != null && pay.controller.status !== 'destroyed',
        });
        return pay;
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
    expect(result.current.present).toBe(present);
    let owner: {
      stripe: StripeClient;
      controller: PlatformPayController;
    } | null = null;
    for (const frame of frames) {
      if (frame.status !== 'ready') {
        continue;
      }
      expect(frame.live).toBe(true);
      if (owner != null && owner.stripe !== frame.stripe) {
        expect(frame.controller).not.toBe(owner.controller);
      }
      owner = { stripe: frame.stripe, controller: frame.controller! };
    }
  });
});
