import {
  DeviceEventEmitter,
  Platform,
  TurboModuleRegistry,
} from 'react-native';
import { act, renderHook } from '@testing-library/react-native';
import {
  FailedError,
  createStripeClient,
  installStripeClient,
  resolveClientArgs,
  useStripeClient,
  type StripeClient,
} from '@stripe/react-native-core';
import { useCheckout } from '../checkout';
import * as createCheckoutModule from '../src/checkout/createCheckout';
import type { CheckoutSession, CreateCheckoutOptions } from '../src/checkout';

jest.mock('@stripe/react-native-core', () => {
  const actual = jest.requireActual('@stripe/react-native-core');
  return {
    ...actual,
    installStripeClient: jest.fn(async () => undefined),
    useStripeClient: jest.fn(() => null),
  };
});

const install = installStripeClient as jest.MockedFunction<
  typeof installStripeClient
>;
const contextClient = useStripeClient as jest.MockedFunction<
  typeof useStripeClient
>;
const getEnforcing = TurboModuleRegistry.getEnforcing.bind(TurboModuleRegistry);

const native = {
  createCheckout: jest.fn(),
  updateCheckoutEmail: jest.fn(),
  updateCheckoutShippingAddress: jest.fn(),
  applyCheckoutPromotionCode: jest.fn(),
  removeCheckoutPromotionCode: jest.fn(),
  clearCheckoutPaymentOption: jest.fn(),
  confirmCheckout: jest.fn(),
  presentCheckoutPaymentElement: jest.fn(),
  destroyCheckout: jest.fn(),
  runCheckoutServerUpdate: jest.fn(),
  completeCheckoutServerUpdate: jest.fn(),
  addListener: jest.fn(),
  removeListeners: jest.fn(),
};

const session = {
  id: 'cs_test',
  availableExpressCheckoutPaymentMethods: {
    applePay: { available: false, type: 'apple_pay' },
    googlePay: { available: false, type: 'google_pay' },
    link: { available: false, type: 'link' },
  },
  livemode: false,
  orderSummaryItems: [],
  discountAmounts: [],
  totals: {
    subtotal: { amount: '$0.00', minorUnitsAmount: 0 },
    taxExclusive: { amount: '$0.00', minorUnitsAmount: 0 },
    taxInclusive: { amount: '$0.00', minorUnitsAmount: 0 },
    discount: { amount: '$0.00', minorUnitsAmount: 0 },
    total: { amount: '$0.00', minorUnitsAmount: 0 },
  },
  status: { type: 'open' },
} as CheckoutSession;

const ready: CreateCheckoutOptions = {
  clientSecret: 'cs_test_secret',
  returnURL: 'example://checkout',
  paymentElement: {},
};

function client(publishableKey: string): StripeClient {
  return createStripeClient({ publishableKey });
}

beforeEach(() => {
  Platform.OS = 'android';
  install.mockReset();
  install.mockResolvedValue(undefined);
  contextClient.mockReset();
  contextClient.mockReturnValue(null);
  Object.values(native).forEach((method) => method.mockReset());
  native.createCheckout.mockResolvedValue({ session });
  native.confirmCheckout.mockResolvedValue({
    status: 'completed',
    paymentStatus: 'unpaid',
  });
  native.updateCheckoutEmail.mockResolvedValue(undefined);
  native.destroyCheckout.mockResolvedValue(undefined);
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
  DeviceEventEmitter.removeAllListeners('checkoutControllerDidUpdate');
  jest.restoreAllMocks();
});

describe('useCheckout', () => {
  it('stays idle during render while disabled', async () => {
    const stripe = client('pk_context');
    contextClient.mockReturnValue(stripe);
    const seen: string[] = [];
    const getConfiguration = jest.fn(async () => ready);
    const { result, rerender } = renderHook(
      (props: { enabled: boolean }) => {
        const checkout = useCheckout({
          enabled: props.enabled,
          getConfiguration,
        });
        seen.push(checkout.status);
        return checkout;
      },
      { initialProps: { enabled: false } }
    );
    expect(seen[0]).toBe('idle');
    expect(result.current.error).toBeNull();
    expect(result.current.paymentElement).toBeNull();
    expect(result.current.controller).toBeNull();
    expect(getConfiguration).not.toHaveBeenCalled();
    await expect(result.current.confirm()).rejects.toMatchObject({
      code: 'Failed',
      message: 'Checkout is disabled.',
    });
    await expect(result.current.reload()).rejects.toMatchObject({
      message: 'Checkout is disabled.',
    });
    expect(native.createCheckout).not.toHaveBeenCalled();

    rerender({ enabled: true });
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    expect(install).not.toHaveBeenCalled();
    expect(getConfiguration).toHaveBeenCalledTimes(1);
    expect(result.current.paymentElement).toBe(
      result.current.controller?.paymentElement
    );
  });

  it('loads on mount, follows updates, and confirms as succeeded', async () => {
    const stripe = client('pk_mount');
    const getConfiguration = jest.fn(async () => ready);
    const { result } = renderHook(() =>
      useCheckout({ client: stripe, getConfiguration })
    );
    expect(result.current.status).toBe('loading');
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    expect(result.current.session).toBe(session);
    const element = result.current.paymentElement;
    const updateEmail = result.current.updateEmail;
    const id = native.createCheckout.mock.calls[0][1];
    act(() => {
      DeviceEventEmitter.emit('checkoutControllerDidUpdate', {
        controllerId: id,
        status: 'updating',
        session: { ...session, email: 'native@example.com' },
      });
    });
    expect(result.current.status).toBe('updating');
    expect(result.current.session?.email).toBe('native@example.com');
    expect(result.current.paymentElement).toBe(element);
    await act(async () => {
      await result.current.updateEmail('jenny@example.com');
    });
    expect(native.updateCheckoutEmail).toHaveBeenCalledWith(
      id,
      'jenny@example.com'
    );

    let resolveConfirm: (value: unknown) => void = () => undefined;
    native.confirmCheckout.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveConfirm = resolve;
      })
    );
    let pending: Promise<unknown> = Promise.resolve();
    act(() => {
      pending = result.current.confirm();
    });
    expect(result.current.status).toBe('confirming');
    act(() => {
      DeviceEventEmitter.emit('checkoutControllerDidUpdate', {
        controllerId: id,
        status: 'updating',
        session: { ...session, email: 'during@example.com' },
      });
    });
    expect(result.current.status).toBe('confirming');
    expect(result.current.session?.email).toBe('during@example.com');
    await act(async () => {
      resolveConfirm({ status: 'completed', paymentStatus: 'unpaid' });
      await pending;
    });
    await expect(pending).resolves.toEqual({
      status: 'succeeded',
      paymentStatus: 'unpaid',
    });
    expect(result.current.status).toBe('updating');
    expect(result.current.error).toBeNull();
    act(() => {
      DeviceEventEmitter.emit('checkoutControllerDidUpdate', {
        controllerId: id,
        status: 'ready',
        session,
      });
    });
    expect(result.current.status).toBe('ready');
    expect(result.current.updateEmail).toBe(updateEmail);
  });

  it.each([
    [{ status: 'canceled' }, { status: 'canceled' }],
    [
      { status: 'failed', error: { code: 'Failed', message: 'Card declined' } },
      {
        status: 'failed',
        error: expect.objectContaining({ message: 'Card declined' }),
      },
    ],
  ])(
    'returns to ready without an error when confirm resolves %j',
    async (nativeResult, expected) => {
      const stripe = client('pk_unsuccessful');
      const { result } = renderHook(() =>
        useCheckout({ client: stripe, getConfiguration: async () => ready })
      );
      await act(async () => {
        await Promise.resolve();
      });
      let resolveConfirm: (value: unknown) => void = () => undefined;
      native.confirmCheckout.mockReturnValueOnce(
        new Promise((resolve) => {
          resolveConfirm = resolve;
        })
      );
      let pending: Promise<unknown> = Promise.resolve();
      act(() => {
        pending = result.current.confirm();
      });
      expect(result.current.status).toBe('confirming');
      await act(async () => {
        resolveConfirm(nativeResult);
        await pending;
      });
      await expect(pending).resolves.toEqual(expected);
      expect(result.current.status).toBe('ready');
      expect(result.current.error).toBeNull();
    }
  );

  it('reloads with the latest configuration and reports load failures', async () => {
    const stripe = client('pk_reload');
    const first = jest.fn(async () => ready);
    const next = jest.fn(async () => ({
      ...ready,
      clientSecret: 'cs_test_next',
    }));
    const { result, rerender } = renderHook(
      (props: { getConfiguration: () => Promise<CreateCheckoutOptions> }) =>
        useCheckout({
          client: stripe,
          getConfiguration: props.getConfiguration,
        }),
      { initialProps: { getConfiguration: first } }
    );
    await act(async () => {
      await Promise.resolve();
    });
    rerender({ getConfiguration: next });
    expect(next).not.toHaveBeenCalled();
    let reloaded: Promise<void> = Promise.resolve();
    await act(async () => {
      reloaded = result.current.reload();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    await reloaded;
    expect(native.destroyCheckout).toHaveBeenCalledTimes(1);
    expect(native.createCheckout).toHaveBeenLastCalledWith(
      {
        clientSecret: 'cs_test_next',
        returnURL: 'example://checkout',
        paymentElement: {},
      },
      expect.any(String),
      resolveClientArgs(stripe)
    );
    expect(result.current.status).toBe('ready');

    const failing = renderHook(() =>
      useCheckout({
        client: stripe,
        getConfiguration: async () => {
          throw new FailedError('session expired');
        },
      })
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(failing.result.current.status).toBe('error');
    expect(failing.result.current.error).toMatchObject({
      message: 'session expired',
    });
    await expect(failing.result.current.confirm()).rejects.toMatchObject({
      message: 'Checkout is not ready.',
    });

    const missing = renderHook(() =>
      useCheckout({ getConfiguration: async () => ready })
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(missing.result.current.error).toMatchObject({
      message:
        'useCheckout requires a StripeClient. Pass { client } or mount StripeClientProvider.',
    });
  });

  it('sets error when confirm throws and destroys on unmount', async () => {
    const stripe = client('pk_throw');
    const { result, unmount } = renderHook(() =>
      useCheckout({ client: stripe, getConfiguration: async () => ready })
    );
    await act(async () => {
      await Promise.resolve();
    });
    native.confirmCheckout.mockRejectedValueOnce({
      code: 'Failed',
      message: 'Checkout requires a resumed activity to confirm.',
    });
    await act(async () => {
      await expect(result.current.confirm()).rejects.toMatchObject({
        code: 'Failed',
        message: 'Checkout requires a resumed activity to confirm.',
      });
    });
    expect(result.current.status).toBe('error');
    expect(result.current.error).toMatchObject({
      message: 'Checkout requires a resumed activity to confirm.',
    });
    const calls = native.createCheckout.mock.calls;
    const id = calls[calls.length - 1]?.[1];
    unmount();
    await act(async () => {
      await Promise.resolve();
    });
    expect(native.destroyCheckout).toHaveBeenCalledWith(id);
  });

  it('destroy() clears the hook without unmounting', async () => {
    const stripe = client('pk_destroy');
    const { result } = renderHook(() =>
      useCheckout({ client: stripe, getConfiguration: async () => ready })
    );
    await act(async () => {
      await Promise.resolve();
    });
    const id = native.createCheckout.mock.calls[0][1];
    expect(result.current.status).toBe('ready');
    await act(async () => {
      await result.current.destroy();
    });
    expect(native.destroyCheckout).toHaveBeenCalledWith(id);
    expect(result.current.status).toBe('idle');
    expect(result.current.error).toBeNull();
    expect(result.current.session).toBeNull();
    expect(result.current.paymentElement).toBeNull();
    expect(result.current.currencySelectorElement).toBeNull();
    expect(result.current.controller).toBeNull();
    await expect(result.current.confirm()).rejects.toMatchObject({
      code: 'Failed',
      message: 'Checkout is not ready.',
    });
    await act(async () => {
      await result.current.destroy();
    });
    expect(native.destroyCheckout).toHaveBeenCalledTimes(1);
  });

  it('forwards the remaining controller methods and keeps the currency selector', async () => {
    native.createCheckout.mockResolvedValueOnce({
      session,
      isCurrencySelectorAvailable: true,
    });
    const stripe = client('pk_methods');
    const { result } = renderHook(() =>
      useCheckout({
        client: stripe,
        getConfiguration: async () => ({
          ...ready,
          currencySelectorElement: {},
        }),
      })
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.currencySelectorElement).toEqual({});
    const id = native.createCheckout.mock.calls[0][1];
    await act(async () => {
      await result.current.updateShippingAddress({
        name: 'Jane',
        address: { country: 'US', postalCode: '94107' },
      });
      await result.current.applyPromotionCode('  SAVE  ');
      await result.current.removePromotionCode();
      await result.current.clearPaymentOption();
    });
    expect(native.updateCheckoutShippingAddress).toHaveBeenCalledWith(id, {
      name: 'Jane',
      address: { country: 'US', postalCode: '94107' },
    });
    expect(native.applyCheckoutPromotionCode).toHaveBeenCalledWith(id, 'SAVE');
    expect(native.removeCheckoutPromotionCode).toHaveBeenCalledWith(id);
    expect(native.clearCheckoutPaymentOption).toHaveBeenCalledWith(id);

    let resolveNative: () => void = () => undefined;
    native.runCheckoutServerUpdate.mockReturnValue(
      new Promise<void>((resolve) => {
        resolveNative = resolve;
      })
    );
    native.completeCheckoutServerUpdate.mockImplementation(async () => {
      resolveNative();
    });
    const callback = jest.fn(async () => undefined);
    let pending: Promise<void> = Promise.resolve();
    act(() => {
      pending = result.current.runServerUpdate(callback);
    });
    const operationId = native.runCheckoutServerUpdate.mock.calls[0][1];
    act(() => {
      DeviceEventEmitter.emit('checkoutServerUpdateRequested', {
        controllerId: id,
        operationId,
      });
    });
    await act(async () => {
      await pending;
    });
    expect(callback).toHaveBeenCalledTimes(1);
    expect(native.completeCheckoutServerUpdate).toHaveBeenCalledWith(
      id,
      operationId,
      null
    );
  });

  it('returns to ready when confirm finishes while native status is confirming', async () => {
    const stripe = client('pk_confirming');
    const { result } = renderHook(() =>
      useCheckout({ client: stripe, getConfiguration: async () => ready })
    );
    await act(async () => {
      await Promise.resolve();
    });
    const id = native.createCheckout.mock.calls[0][1];
    let resolveConfirm: (value: unknown) => void = () => undefined;
    native.confirmCheckout.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveConfirm = resolve;
      })
    );
    let pending: Promise<unknown> = Promise.resolve();
    act(() => {
      pending = result.current.confirm();
    });
    act(() => {
      DeviceEventEmitter.emit('checkoutControllerDidUpdate', {
        controllerId: id,
        status: 'confirming',
        session,
      });
    });
    expect(result.current.status).toBe('confirming');
    await act(async () => {
      resolveConfirm({ status: 'succeeded', paymentStatus: 'paid' });
      await pending;
    });
    expect(result.current.status).toBe('ready');
    expect(await pending).toEqual({
      status: 'succeeded',
      paymentStatus: 'paid',
    });
  });

  it('stores a generic error when loading throws a non-Error', async () => {
    const stripe = client('pk_string');
    const { result } = renderHook(() =>
      useCheckout({
        client: stripe,
        getConfiguration: async () => {
          throw 'session expired';
        },
      })
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('error');
    expect(result.current.error).toMatchObject({
      code: 'Failed',
      message: 'The operation failed',
    });
  });

  it('destroys a controller that resolves after unmount', async () => {
    let resolveCreate: (value: unknown) => void = () => undefined;
    native.createCheckout.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveCreate = resolve;
      })
    );
    const stripe = client('pk_unmount');
    const { unmount } = renderHook(() =>
      useCheckout({ client: stripe, getConfiguration: async () => ready })
    );
    await act(async () => {
      await Promise.resolve();
    });
    unmount();
    await act(async () => {
      resolveCreate({ session });
      await Promise.resolve();
    });
    expect(native.destroyCheckout).toHaveBeenCalledTimes(1);
    const id = native.createCheckout.mock.calls[0][1];
    expect(native.destroyCheckout).toHaveBeenCalledWith(id);
  });

  it('maps a destroyed controller to the error status', async () => {
    const stripe = client('pk_destroyed');
    const { result } = renderHook(() =>
      useCheckout({ client: stripe, getConfiguration: async () => ready })
    );
    await act(async () => {
      await Promise.resolve();
    });
    const id = native.createCheckout.mock.calls[0][1];
    act(() => {
      DeviceEventEmitter.emit('checkoutControllerDidUpdate', {
        controllerId: id,
        status: 'destroyed',
        session,
      });
    });
    expect(result.current.status).toBe('error');
    expect(result.current.error).toBeNull();
  });

  it('drops a configuration that resolves after reload', async () => {
    let releaseFirst: (value: CreateCheckoutOptions) => void = () => undefined;
    let calls = 0;
    const stripe = client('pk_stale');
    const { result } = renderHook(() =>
      useCheckout({
        client: stripe,
        getConfiguration: () =>
          new Promise<CreateCheckoutOptions>((resolve) => {
            calls += 1;
            if (calls === 1) {
              releaseFirst = resolve;
              return;
            }
            resolve(ready);
          }),
      })
    );
    await act(async () => {
      await Promise.resolve();
    });
    let reloaded: Promise<void> = Promise.resolve();
    await act(async () => {
      reloaded = result.current.reload();
      await Promise.resolve();
      await Promise.resolve();
    });
    await act(async () => {
      releaseFirst(ready);
      await reloaded;
    });
    expect(native.createCheckout).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe('ready');
    expect(calls).toBe(2);
  });

  it('ignores a controller update emitted while destroy clears the handle', async () => {
    const stripe = client('pk_stale_update');
    const { result } = renderHook(() =>
      useCheckout({ client: stripe, getConfiguration: async () => ready })
    );
    await act(async () => {
      await Promise.resolve();
    });
    const id = native.createCheckout.mock.calls[0][1];
    const controller = result.current.controller;
    if (controller == null) {
      throw new Error('expected a controller');
    }
    jest.spyOn(controller, 'destroy').mockImplementation(async () => {
      DeviceEventEmitter.emit('checkoutControllerDidUpdate', {
        controllerId: id,
        status: 'updating',
        session: { ...session, email: 'stale@example.com' },
      });
    });
    await act(async () => {
      await result.current.destroy();
    });
    expect(result.current.status).toBe('idle');
    expect(result.current.session).toBeNull();
    expect(result.current.error).toBeNull();
  });

  it('keeps idle when confirm settles after destroy', async () => {
    const stripe = client('pk_late_confirm');
    const { result } = renderHook(() =>
      useCheckout({ client: stripe, getConfiguration: async () => ready })
    );
    await act(async () => {
      await Promise.resolve();
    });
    let resolveConfirm: (value: unknown) => void = () => undefined;
    native.confirmCheckout.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveConfirm = resolve;
      })
    );
    let pending: Promise<unknown> = Promise.resolve();
    act(() => {
      pending = result.current.confirm();
    });
    await act(async () => {
      await result.current.destroy();
    });
    await act(async () => {
      resolveConfirm({ status: 'completed', paymentStatus: 'paid' });
      await expect(pending).resolves.toEqual({
        status: 'succeeded',
        paymentStatus: 'paid',
      });
    });
    expect(result.current.status).toBe('idle');
    expect(result.current.error).toBeNull();

    const failing = renderHook(() =>
      useCheckout({ client: stripe, getConfiguration: async () => ready })
    );
    await act(async () => {
      await Promise.resolve();
    });
    let rejectConfirm: (reason: unknown) => void = () => undefined;
    native.confirmCheckout.mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        rejectConfirm = reject;
      })
    );
    let rejected: Promise<unknown> = Promise.resolve();
    act(() => {
      rejected = failing.result.current.confirm();
    });
    await act(async () => {
      await failing.result.current.destroy();
    });
    await act(async () => {
      rejectConfirm({ code: 'Failed', message: 'late failure' });
      await expect(rejected).rejects.toMatchObject({
        code: 'Failed',
        message: 'late failure',
      });
    });
    expect(failing.result.current.status).toBe('idle');
    expect(failing.result.current.error).toBeNull();
  });

  it('wraps a non-Error thrown by confirm', async () => {
    const stripe = client('pk_non_error');
    const { result } = renderHook(() =>
      useCheckout({ client: stripe, getConfiguration: async () => ready })
    );
    await act(async () => {
      await Promise.resolve();
    });
    const controller = result.current.controller;
    if (controller == null) {
      throw new Error('expected a controller');
    }
    jest.spyOn(controller, 'confirm').mockRejectedValueOnce('nope');
    await act(async () => {
      await expect(result.current.confirm()).rejects.toMatchObject({
        code: 'Failed',
        message: 'The operation failed',
      });
    });
    expect(result.current.status).toBe('error');
    expect(result.current.error).toMatchObject({
      message: 'The operation failed',
    });
  });

  it('destroy() while disabled does not call native', async () => {
    const stripe = client('pk_disabled_destroy');
    const { result } = renderHook(() =>
      useCheckout({
        client: stripe,
        enabled: false,
        getConfiguration: async () => ready,
      })
    );
    await act(async () => {
      await result.current.destroy();
    });
    expect(native.createCheckout).not.toHaveBeenCalled();
    expect(native.destroyCheckout).not.toHaveBeenCalled();
    expect(result.current.status).toBe('idle');
    expect(result.current.session).toBeNull();
  });

  it('destroys the controller once when publishing it fails', async () => {
    const original = createCheckoutModule.createCheckoutController;
    jest
      .spyOn(createCheckoutModule, 'createCheckoutController')
      .mockImplementation(async (stripeClient, options, onUpdate) => {
        const created = await original(stripeClient, options, onUpdate);
        const sessionDescriptor = Object.getOwnPropertyDescriptor(
          created,
          'session'
        );
        let thrown = false;
        Object.defineProperty(created, 'session', {
          configurable: true,
          get() {
            if (!thrown) {
              thrown = true;
              throw new Error('session failed');
            }
            return sessionDescriptor?.get?.call(created);
          },
        });
        return created;
      });
    const stripe = client('pk_publish');
    const { result, unmount } = renderHook(() =>
      useCheckout({ client: stripe, getConfiguration: async () => ready })
    );
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    const id = native.createCheckout.mock.calls[0][1];
    expect(result.current.status).toBe('error');
    expect(result.current.error).toMatchObject({ message: 'session failed' });
    expect(result.current.controller).toBeNull();
    expect(native.destroyCheckout).toHaveBeenCalledTimes(1);
    expect(native.destroyCheckout).toHaveBeenCalledWith(id);
    unmount();
    await act(async () => {
      await Promise.resolve();
    });
    expect(native.destroyCheckout).toHaveBeenCalledTimes(1);
  });

  it('drops a publish failure that settles after unmount', async () => {
    let releaseDestroy: () => void = () => undefined;
    native.destroyCheckout.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          releaseDestroy = () => resolve();
        })
    );
    const original = createCheckoutModule.createCheckoutController;
    jest
      .spyOn(createCheckoutModule, 'createCheckoutController')
      .mockImplementation(async (stripeClient, options, onUpdate) => {
        const created = await original(stripeClient, options, onUpdate);
        Object.defineProperty(created, 'session', {
          configurable: true,
          get() {
            throw new Error('session failed');
          },
        });
        return created;
      });
    const stripe = client('pk_publish_unmount');
    const { unmount } = renderHook(() =>
      useCheckout({ client: stripe, getConfiguration: async () => ready })
    );
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(native.destroyCheckout).toHaveBeenCalledTimes(1);
    const nativeCalls = Object.fromEntries(
      Object.entries(native).map(([name, fn]) => [name, fn.mock.calls.length])
    );
    unmount();
    await act(async () => {
      releaseDestroy();
      await Promise.resolve();
    });
    expect(native.destroyCheckout).toHaveBeenCalledTimes(1);
    expect(
      Object.fromEntries(
        Object.entries(native).map(([name, fn]) => [name, fn.mock.calls.length])
      )
    ).toEqual(nativeCalls);
  });

  it('destroys the controller when enabled turns false after ready', async () => {
    const stripe = client('pk_disable');
    const { result, rerender } = renderHook(
      (props: { enabled: boolean }) =>
        useCheckout({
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
    const id = native.createCheckout.mock.calls[0][1];
    rerender({ enabled: false });
    await act(async () => {
      await Promise.resolve();
    });
    expect(native.destroyCheckout).toHaveBeenCalledTimes(1);
    expect(native.destroyCheckout).toHaveBeenCalledWith(id);
    expect(result.current.status).toBe('idle');
    expect(result.current.controller).toBeNull();
    expect(result.current.session).toBeNull();
    await expect(result.current.confirm()).rejects.toMatchObject({
      message: 'Checkout is disabled.',
    });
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
        const checkout = useCheckout({
          client: props.stripe,
          enabled: props.enabled,
          getConfiguration: async () => ready,
        });
        frames.push({
          status: checkout.status,
          stripe: props.stripe,
          controller: checkout.controller,
          live:
            checkout.controller != null &&
            checkout.controller.status !== 'destroyed',
          nativeClient:
            native.createCheckout.mock.calls[
              native.createCheckout.mock.calls.length - 1
            ]?.[2],
        });
        return checkout;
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
});
