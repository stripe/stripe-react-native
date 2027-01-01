import { NativeEventEmitter, TurboModuleRegistry } from 'react-native';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import {
  FailedError,
  createStripeClient,
  useStripeClient,
  type StripeClient,
} from '@stripe/react-native-core';
import { useCheckout } from '../src/checkout';
import type { CheckoutSession, CreateCheckoutOptions } from '../src/checkout';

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
  createCheckout: jest.fn(),
  destroyCheckout: jest.fn(),
  updateCheckoutEmail: jest.fn(),
  updateCheckoutShippingAddress: jest.fn(),
  applyCheckoutPromotionCode: jest.fn(),
  removeCheckoutPromotionCode: jest.fn(),
  clearCheckoutPaymentOption: jest.fn(),
  presentCheckoutPaymentElement: jest.fn(),
  confirmCheckout: jest.fn(),
  runCheckoutServerUpdate: jest.fn(),
  completeCheckoutServerUpdate: jest.fn(),
};

const listeners = new Map<string, Set<(event: unknown) => void>>();
const rootEmitter = {
  addListener: jest.fn(),
  removeListeners: jest.fn(),
};

const session: CheckoutSession = {
  id: 'cs_test',
  availableExpressCheckoutPaymentMethods: {
    applePay: { available: false, type: 'apple_pay' },
    googlePay: { available: false, type: 'google_pay' },
    link: { available: false, type: 'link' },
  },
  currency: 'usd',
  livemode: false,
  status: { type: 'open' },
  orderSummaryItems: [],
  discountAmounts: [],
  totals: {
    subtotal: { amount: '$0.00', minorUnitsAmount: 0 },
    taxExclusive: { amount: '$0.00', minorUnitsAmount: 0 },
    taxInclusive: { amount: '$0.00', minorUnitsAmount: 0 },
    discount: { amount: '$0.00', minorUnitsAmount: 0 },
    total: { amount: '$10.00', minorUnitsAmount: 1000 },
  },
};

const options: CreateCheckoutOptions = {
  clientSecret: 'cs_test_secret',
  returnURL: 'example://checkout',
  paymentElement: {},
  currencySelectorElement: {},
};

function client(key = 'pk_test_checkout'): StripeClient {
  return createStripeClient({ publishableKey: key });
}

function emit(name: string, event: unknown) {
  listeners.get(name)?.forEach((listener) => listener(event));
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

function renderCheckout(
  overrides: Partial<{
    enabled: boolean;
    client: StripeClient | null;
    getConfiguration: () => Promise<CreateCheckoutOptions>;
  }> = {}
) {
  const stripe = overrides.client === undefined ? client() : overrides.client;
  return renderHook(
    (props: {
      enabled: boolean;
      client: StripeClient | null;
      getConfiguration: () => Promise<CreateCheckoutOptions>;
    }) =>
      useCheckout({
        enabled: props.enabled,
        client: props.client ?? undefined,
        getConfiguration: props.getConfiguration,
      }),
    {
      initialProps: {
        enabled: overrides.enabled ?? true,
        client: stripe,
        getConfiguration: overrides.getConfiguration ?? (async () => options),
      },
    }
  );
}

beforeEach(() => {
  listeners.clear();
  contextClient.mockReset();
  contextClient.mockReturnValue(null);
  jest
    .spyOn(NativeEventEmitter.prototype, 'addListener')
    .mockImplementation((name, listener) => {
      const eventName = String(name);
      const callbacks = listeners.get(eventName) ?? new Set();
      listeners.set(eventName, callbacks);
      callbacks.add(listener as (event: unknown) => void);
      return {
        remove: () => callbacks.delete(listener as (event: unknown) => void),
      } as never;
    });
  native.createCheckout.mockReset().mockResolvedValue({
    session,
    isCurrencySelectorAvailable: true,
  });
  native.destroyCheckout.mockReset().mockResolvedValue(undefined);
  native.updateCheckoutEmail.mockReset().mockResolvedValue(undefined);
  native.confirmCheckout.mockReset().mockResolvedValue({
    status: 'completed',
    paymentStatus: 'paid',
  });
  jest.spyOn(TurboModuleRegistry, 'getEnforcing').mockImplementation(((
    name: string
  ) => {
    if (name === 'StripePayments') {
      return native;
    }
    if (name === 'StripeSdk') {
      return rootEmitter;
    }
    return getEnforcing(name);
  }) as typeof TurboModuleRegistry.getEnforcing);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('useCheckout', () => {
  it('re-renders when a native session or status event arrives', async () => {
    const hook = renderCheckout();
    await waitFor(() => expect(hook.result.current.status).toBe('ready'));
    const { updateEmail } = hook.result.current;
    const id = native.createCheckout.mock.calls[0][1];
    const updated = { ...session, email: 'native@example.com' };
    act(() => {
      emit('checkoutControllerDidUpdate', {
        controllerId: id,
        status: 'updating',
        session: updated,
      });
    });
    expect(hook.result.current.status).toBe('updating');
    expect(hook.result.current.session).toEqual(updated);
    const sameStatus = { ...updated, email: 'again@example.com' };
    act(() => {
      emit('checkoutControllerDidUpdate', {
        controllerId: id,
        status: 'updating',
        session: sameStatus,
      });
    });
    expect(hook.result.current.status).toBe('updating');
    expect(hook.result.current.session).toEqual(sameStatus);
    expect(hook.result.current.updateEmail).toBe(updateEmail);
    hook.unmount();
  });

  it('does not create Checkout from a getConfiguration that finishes after reload', async () => {
    const first = deferred<CreateCheckoutOptions>();
    const getConfiguration = jest
      .fn()
      .mockReturnValueOnce(first.promise)
      .mockResolvedValue(options);
    const hook = renderCheckout({ getConfiguration });
    await waitFor(() => expect(getConfiguration).toHaveBeenCalledTimes(1));

    await act(async () => {
      hook.result.current.reload().catch(() => undefined);
    });
    await act(async () => {
      first.resolve({ ...options, clientSecret: 'stale' });
    });
    await waitFor(() => expect(hook.result.current.status).toBe('ready'));
    expect(hook.result.current.session?.id).toBe('cs_test');
    expect(
      native.createCheckout.mock.calls.filter(
        (call) => call[0].clientSecret === 'stale'
      )
    ).toHaveLength(0);
    hook.unmount();
  });

  it('destroys a native create that finishes after disable', async () => {
    const pendingCreate = deferred<{
      session: CheckoutSession;
      isCurrencySelectorAvailable: boolean;
    }>();
    native.createCheckout.mockReturnValueOnce(pendingCreate.promise);
    const hook = renderCheckout();
    await waitFor(() => expect(native.createCheckout).toHaveBeenCalledTimes(1));
    const id = native.createCheckout.mock.calls[0][1];
    hook.rerender({
      enabled: false,
      client: client(),
      getConfiguration: async () => options,
    });
    expect(hook.result.current.status).toBe('idle');
    await act(async () => {
      pendingCreate.resolve({ session, isCurrencySelectorAvailable: true });
    });
    await waitFor(() =>
      expect(native.destroyCheckout).toHaveBeenCalledWith(id)
    );
    expect(hook.result.current.session).toBeNull();
    expect(hook.result.current.status).toBe('idle');
    hook.unmount();
  });

  it('destroys a native create that finishes after unmount', async () => {
    const pendingCreate = deferred<{
      session: CheckoutSession;
      isCurrencySelectorAvailable: boolean;
    }>();
    native.createCheckout.mockReturnValueOnce(pendingCreate.promise);
    const hook = renderCheckout();
    await waitFor(() => expect(native.createCheckout).toHaveBeenCalledTimes(1));
    const id = native.createCheckout.mock.calls[0][1];
    hook.unmount();
    await act(async () => {
      pendingCreate.resolve({ session, isCurrencySelectorAvailable: true });
    });
    await waitFor(() =>
      expect(native.destroyCheckout).toHaveBeenCalledWith(id)
    );
  });

  it('keeps only the newest of two quick reloads', async () => {
    const hook = renderCheckout();
    await waitFor(() => expect(hook.result.current.status).toBe('ready'));
    const firstReload = deferred<{
      session: CheckoutSession;
      isCurrencySelectorAvailable: boolean;
    }>();
    const secondReload = deferred<{
      session: CheckoutSession;
      isCurrencySelectorAvailable: boolean;
    }>();
    native.createCheckout
      .mockReturnValueOnce(firstReload.promise)
      .mockReturnValueOnce(secondReload.promise);

    let first!: Promise<void>;
    let second!: Promise<void>;
    act(() => {
      first = hook.result.current.reload();
    });
    await waitFor(() => expect(native.createCheckout).toHaveBeenCalledTimes(2));
    act(() => {
      second = hook.result.current.reload();
    });
    await waitFor(() => expect(native.createCheckout).toHaveBeenCalledTimes(3));
    await act(async () => {
      firstReload.resolve({
        session: { ...session, email: 'old@example.com' },
        isCurrencySelectorAvailable: true,
      });
    });
    await waitFor(() => expect(native.destroyCheckout).toHaveBeenCalled());
    await act(async () => {
      secondReload.resolve({
        session: { ...session, email: 'new@example.com' },
        isCurrencySelectorAvailable: true,
      });
    });
    await act(async () => {
      await Promise.all([first, second]);
    });
    expect(hook.result.current.session?.email).toBe('new@example.com');
    expect(native.createCheckout).toHaveBeenCalledTimes(3);
    hook.unmount();
  });

  it('returns failed from confirm before ready and rejects the other methods', async () => {
    const pending = deferred<CreateCheckoutOptions>();
    const hook = renderCheckout({
      getConfiguration: () => pending.promise,
    });
    expect(hook.result.current.status).toBe('loading');
    await expect(hook.result.current.confirm()).resolves.toMatchObject({
      status: 'failed',
    });
    await expect(
      hook.result.current.updateEmail('a@b.c')
    ).rejects.toBeInstanceOf(FailedError);
    await expect(
      hook.result.current.updateShippingAddress({ address: null })
    ).rejects.toBeInstanceOf(FailedError);
    await expect(
      hook.result.current.applyPromotionCode('SAVE')
    ).rejects.toBeInstanceOf(FailedError);
    await expect(
      hook.result.current.removePromotionCode()
    ).rejects.toBeInstanceOf(FailedError);
    await expect(
      hook.result.current.runServerUpdate(async () => undefined)
    ).rejects.toBeInstanceOf(FailedError);
    await expect(
      hook.result.current.clearPaymentOption()
    ).rejects.toBeInstanceOf(FailedError);
    pending.resolve(options);
    hook.unmount();
  });

  it('returns the real confirm answer after reload or unmount', async () => {
    const hook = renderCheckout();
    await waitFor(() => expect(hook.result.current.status).toBe('ready'));
    const nativeConfirmation = deferred<{
      status: string;
      paymentStatus: string;
    }>();
    native.confirmCheckout.mockReturnValueOnce(nativeConfirmation.promise);
    const confirmation = hook.result.current.confirm();
    const pendingReload = deferred<{
      session: CheckoutSession;
      isCurrencySelectorAvailable: boolean;
    }>();
    native.createCheckout.mockReturnValueOnce(pendingReload.promise);
    await act(async () => {
      hook.result.current.reload().catch(() => undefined);
    });
    await waitFor(() => expect(hook.result.current.status).toBe('loading'));
    await expect(hook.result.current.confirm()).resolves.toMatchObject({
      status: 'failed',
    });
    nativeConfirmation.resolve({ status: 'completed', paymentStatus: 'paid' });
    await expect(confirmation).resolves.toEqual({
      status: 'succeeded',
      paymentStatus: 'paid',
    });
    await act(async () => {
      pendingReload.resolve({ session, isCurrencySelectorAvailable: true });
    });

    await waitFor(() => expect(hook.result.current.status).toBe('ready'));
    const second = deferred<{ status: string; paymentStatus: string }>();
    native.confirmCheckout.mockReturnValueOnce(second.promise);
    const afterUnmount = hook.result.current.confirm();
    hook.unmount();
    second.resolve({ status: 'completed', paymentStatus: 'paid' });
    await expect(afterUnmount).resolves.toEqual({
      status: 'succeeded',
      paymentStatus: 'paid',
    });
  });

  it('creates a new controller when the client changes', async () => {
    const first = client('pk_one');
    const second = client('pk_two');
    const hook = renderCheckout({ client: first });
    await waitFor(() => expect(hook.result.current.status).toBe('ready'));
    const firstId = native.createCheckout.mock.calls[0][1];
    hook.rerender({
      enabled: true,
      client: second,
      getConfiguration: async () => options,
    });
    await waitFor(() => expect(native.createCheckout).toHaveBeenCalledTimes(2));
    expect(native.destroyCheckout).toHaveBeenCalledWith(firstId);
    expect(native.createCheckout.mock.calls[1][1]).not.toBe(firstId);
    hook.unmount();
  });

  it('returns a null currency selector when native says it is not available', async () => {
    native.createCheckout.mockResolvedValueOnce({
      session,
      isCurrencySelectorAvailable: false,
    });
    const hook = renderCheckout();
    await waitFor(() => expect(hook.result.current.status).toBe('ready'));
    expect(hook.result.current.currencySelectorElement).toBeNull();
    hook.unmount();
  });

  it('returns a null Express Checkout Element until a wallet is available', async () => {
    const onResult = jest.fn();
    const hook = renderCheckout({
      getConfiguration: async () => ({
        ...options,
        expressCheckoutElement: { onResult },
      }),
    });
    expect(hook.result.current.expressCheckoutElement).toBeNull();
    await waitFor(() => expect(hook.result.current.status).toBe('ready'));
    expect(hook.result.current.expressCheckoutElement).toBeNull();
    const walletSession = {
      ...session,
      availableExpressCheckoutPaymentMethods: {
        applePay: { available: true, type: 'apple_pay' },
        googlePay: { available: false, type: 'google_pay' },
        link: { available: false, type: 'link' },
      },
    };
    act(() => {
      emit('checkoutControllerDidUpdate', {
        controllerId: native.createCheckout.mock.calls[0][1],
        status: 'ready',
        session: walletSession,
      });
    });
    expect(hook.result.current.expressCheckoutElement).not.toBeNull();
    emit('checkoutExpressCheckoutDidComplete', {
      controllerId: native.createCheckout.mock.calls[0][1],
      result: { status: 'completed', paymentStatus: 'paid' },
    });
    expect(onResult).toHaveBeenCalledWith({
      status: 'succeeded',
      paymentStatus: 'paid',
    });
    hook.unmount();
  });

  it('stays idle when enabled is false', async () => {
    const getConfiguration = jest.fn(async () => options);
    const hook = renderCheckout({ enabled: false, getConfiguration });
    expect(hook.result.current.status).toBe('idle');
    expect(getConfiguration).not.toHaveBeenCalled();
    hook.unmount();
  });

  it('reports an error when Checkout cannot be created', async () => {
    native.createCheckout.mockRejectedValueOnce(
      Object.assign(new Error('Expired secret'), { code: 'Failed' })
    );
    const hook = renderCheckout();
    await waitFor(() => expect(hook.result.current.status).toBe('error'));
    expect(hook.result.current.error).toMatchObject({
      message: 'Expired secret',
    });
    expect(hook.result.current.session).toBeNull();
    hook.unmount();
  });

  it('fails without a client and does not call native', async () => {
    const hook = renderCheckout({ client: null });
    await waitFor(() => expect(hook.result.current.status).toBe('error'));
    expect(hook.result.current.error).toMatchObject({
      message:
        'useCheckout requires a StripeClient. Pass { client } or mount StripeClientProvider.',
    });
    expect(native.createCheckout).not.toHaveBeenCalled();
    hook.unmount();
  });

  it('does not create Checkout when getConfiguration finishes after disable', async () => {
    const pending = deferred<CreateCheckoutOptions>();
    const hook = renderCheckout({
      getConfiguration: () => pending.promise,
    });
    await waitFor(() => expect(hook.result.current.status).toBe('loading'));
    hook.rerender({
      enabled: false,
      client: client(),
      getConfiguration: () => pending.promise,
    });
    expect(hook.result.current.status).toBe('idle');
    await act(async () => {
      pending.resolve(options);
    });
    expect(native.createCheckout).not.toHaveBeenCalled();
    expect(hook.result.current.status).toBe('idle');
    hook.unmount();
  });

  it('forwards mutations to native after Checkout is ready', async () => {
    const hook = renderCheckout();
    await waitFor(() => expect(hook.result.current.status).toBe('ready'));
    const id = native.createCheckout.mock.calls[0][1];
    await act(async () => {
      await hook.result.current.updateEmail('ada@example.com');
    });
    expect(native.updateCheckoutEmail).toHaveBeenCalledWith(
      id,
      'ada@example.com'
    );
    hook.unmount();
  });

  it('reports a destroyed controller and refuses confirm and mutations', async () => {
    const hook = renderCheckout();
    await waitFor(() => expect(hook.result.current.status).toBe('ready'));
    const id = native.createCheckout.mock.calls[0][1];
    act(() => {
      emit('checkoutControllerDidUpdate', {
        controllerId: id,
        status: 'destroyed',
        session,
      });
    });
    await waitFor(() => expect(hook.result.current.status).toBe('error'));
    expect(hook.result.current.error).toMatchObject({
      message: 'The Checkout controller was destroyed.',
    });
    expect(hook.result.current.session).toBeNull();
    await expect(hook.result.current.confirm()).resolves.toMatchObject({
      status: 'failed',
      error: { message: 'Checkout has not loaded a controller.' },
    });
    await expect(
      hook.result.current.updateEmail('ada@example.com')
    ).rejects.toMatchObject({
      message: 'Checkout has not loaded a controller.',
    });
    hook.unmount();
  });
});

describe('checkout exports', () => {
  it('exports the new names from /checkout and not from the main entry', () => {
    const checkout = require('../src/checkout') as Record<string, unknown>;
    const main = require('../src') as Record<string, unknown>;
    for (const name of [
      'useCheckout',
      'CheckoutPaymentElementView',
      'CheckoutCurrencySelectorElementView',
      'CheckoutExpressCheckoutElementView',
      'createCheckout',
    ]) {
      expect(checkout[name]).toEqual(expect.anything());
      expect(main[name]).toBeUndefined();
    }
    expect(checkout.checkoutBinding).toBeUndefined();
  });
});
