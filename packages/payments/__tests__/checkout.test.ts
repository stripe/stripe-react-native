import {
  DeviceEventEmitter,
  NativeEventEmitter,
  Platform,
  TurboModuleRegistry,
} from 'react-native';
import {
  FailedError,
  StripeError,
  StripeWebUnsupportedError,
  createStripeClient,
  resolveClientArgs,
  type StripeClient,
} from '@stripe/react-native-core';
import { createCheckout } from '../src/checkout';
import { checkoutBinding } from '../src/checkout/binding';
import type { CheckoutSession, CreateCheckoutOptions } from '../src/checkout';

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
    total: { amount: '$0.00', minorUnitsAmount: 0 },
  },
};

const options: CreateCheckoutOptions = {
  clientSecret: 'cs_test_secret',
  returnURL: 'example://checkout',
  paymentElement: {},
};

function client(): StripeClient {
  return createStripeClient({ publishableKey: 'pk_test_checkout' });
}

function emit(name: string, event: unknown) {
  listeners.get(name)?.forEach((listener) => listener(event));
}

beforeEach(() => {
  listeners.clear();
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
  native.createCheckout.mockReset().mockResolvedValue({ session });
  native.destroyCheckout.mockReset().mockResolvedValue(undefined);
  native.updateCheckoutEmail.mockReset().mockResolvedValue(undefined);
  native.updateCheckoutShippingAddress.mockReset().mockResolvedValue(undefined);
  native.applyCheckoutPromotionCode.mockReset().mockResolvedValue(undefined);
  native.removeCheckoutPromotionCode.mockReset().mockResolvedValue(undefined);
  native.clearCheckoutPaymentOption.mockReset().mockResolvedValue(undefined);
  native.presentCheckoutPaymentElement.mockReset().mockResolvedValue(undefined);
  native.confirmCheckout.mockReset().mockResolvedValue(undefined);
  native.runCheckoutServerUpdate.mockReset().mockResolvedValue(undefined);
  native.completeCheckoutServerUpdate.mockReset().mockResolvedValue(undefined);
  rootEmitter.addListener.mockClear();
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

describe('createCheckout', () => {
  it('listens for Checkout events on the root StripeSdk module on iOS', async () => {
    const checkout = await createCheckout(client(), options);
    if (Platform.OS === 'ios') {
      expect(TurboModuleRegistry.getEnforcing).toHaveBeenCalledWith(
        'StripeSdk'
      );
      expect(NativeEventEmitter.prototype.addListener).toHaveBeenCalledWith(
        'checkoutControllerDidUpdate',
        expect.any(Function)
      );
    }
    await checkout.destroy();
  });

  it('creates a controller and sends the call client', async () => {
    const stripe = client();
    const checkout = await createCheckout(stripe, options);
    expect(native.createCheckout).toHaveBeenCalledTimes(1);
    expect(native.createCheckout.mock.calls[0]).toHaveLength(3);
    expect(native.createCheckout.mock.calls[0][0]).toEqual({
      clientSecret: 'cs_test_secret',
      returnURL: 'example://checkout',
      paymentElement: {},
    });
    expect(native.createCheckout.mock.calls[0][2]).toEqual(
      resolveClientArgs(stripe)
    );
    expect(checkout.session).toEqual(session);
    expect(checkout.status).toBe('ready');
    expect(checkout.paymentElement).not.toBeNull();
    expect(checkout.currencySelectorElement).toBeNull();
    await checkout.destroy();
  });

  it('exposes a currency selector only when native says it is available', async () => {
    native.createCheckout.mockResolvedValueOnce({
      session,
      isCurrencySelectorAvailable: true,
    });
    const available = await createCheckout(client(), {
      ...options,
      currencySelectorElement: {},
    });
    expect(native.createCheckout.mock.calls[0][0]).toEqual({
      clientSecret: 'cs_test_secret',
      returnURL: 'example://checkout',
      paymentElement: {},
      currencySelectorElement: {},
    });
    expect(available.currencySelectorElement).not.toBeNull();
    await available.destroy();

    native.createCheckout.mockResolvedValueOnce({
      session,
      isCurrencySelectorAvailable: false,
    });
    const unavailable = await createCheckout(client(), {
      ...options,
      currencySelectorElement: {},
    });
    expect(unavailable.currencySelectorElement).toBeNull();
    await unavailable.destroy();
  });

  it('throws when native resolves a client_mismatch error', async () => {
    native.createCheckout.mockResolvedValueOnce({
      error: {
        code: 'Failed',
        message:
          'createCheckout on Android can only use the installed Stripe client.',
        stripeErrorCode: 'client_mismatch',
      },
    });
    await expect(createCheckout(client(), options)).rejects.toMatchObject({
      code: 'Failed',
      stripeErrorCode: 'client_mismatch',
    });
  });

  it('throws when the client is missing', async () => {
    await expect(
      createCheckout(null as unknown as StripeClient, options)
    ).rejects.toBeInstanceOf(FailedError);
    expect(native.createCheckout).not.toHaveBeenCalled();
  });

  it('lets several controllers live at once', async () => {
    const first = await createCheckout(client(), options);
    const second = await createCheckout(client(), options);
    expect(native.createCheckout.mock.calls[0][1]).not.toBe(
      native.createCheckout.mock.calls[1][1]
    );
    await first.destroy();
    await second.destroy();
  });

  it('applies matching controller updates and ignores another controller', async () => {
    const first = await createCheckout(client(), options);
    const second = await createCheckout(client(), options);
    const firstId = native.createCheckout.mock.calls[0][1];
    const updated = { ...session, email: 'updated@example.com' };
    emit('checkoutControllerDidUpdate', {
      controllerId: firstId,
      status: 'updating',
      session: updated,
    });
    expect(first.session).toEqual(updated);
    expect(first.status).toBe('updating');
    expect(second.session).toEqual(session);
    expect(second.status).toBe('ready');
    emit('checkoutControllerDidUpdate', {
      controllerId: 'other',
      status: 'confirming',
      session: updated,
    });
    expect(first.status).toBe('updating');
    await first.destroy();
    await second.destroy();
  });

  it('forwards mutations and maps native errors', async () => {
    const checkout = await createCheckout(client(), options);
    const id = native.createCheckout.mock.calls[0][1];
    await checkout.updateEmail(null);
    await checkout.updateShippingAddress({
      name: 'Ada',
      address: { country: 'US' },
    });
    await checkout.updateShippingAddress({ address: null });
    await checkout.applyPromotionCode(' SAVE10 ');
    await checkout.removePromotionCode();
    await checkout.clearPaymentOption();
    expect(native.updateCheckoutEmail).toHaveBeenCalledWith(id, null);
    expect(native.updateCheckoutShippingAddress).toHaveBeenNthCalledWith(
      1,
      id,
      {
        name: 'Ada',
        address: { country: 'US' },
      }
    );
    expect(native.updateCheckoutShippingAddress).toHaveBeenNthCalledWith(
      2,
      id,
      {
        address: null,
      }
    );
    expect(native.applyCheckoutPromotionCode).toHaveBeenCalledWith(
      id,
      'SAVE10'
    );
    native.updateCheckoutEmail.mockRejectedValueOnce(
      Object.assign(new Error('No such promotion code'), { code: 'Failed' })
    );
    await expect(checkout.updateEmail('a@b.c')).rejects.toBeInstanceOf(
      StripeError
    );
    native.updateCheckoutEmail.mockRejectedValueOnce(
      Object.assign(new Error('Canceled'), {
        code: 'Canceled',
        userInfo: { localizedMessage: 'The customer canceled' },
      })
    );
    await expect(checkout.updateEmail(null)).rejects.toMatchObject({
      name: 'CanceledError',
      code: 'Canceled',
      message: 'Canceled',
      localizedMessage: 'The customer canceled',
    });
    native.updateCheckoutEmail.mockRejectedValueOnce(
      Object.assign(new Error('Timed out'), {
        code: 'Timeout',
        userInfo: { localizedMessage: 'The request timed out' },
      })
    );
    await expect(checkout.updateEmail(null)).rejects.toMatchObject({
      name: 'TimeoutError',
      code: 'Timeout',
      message: 'Timed out',
      localizedMessage: 'The request timed out',
    });
    await checkout.destroy();
  });

  it('runs a server update and ignores another controller', async () => {
    const checkout = await createCheckout(client(), options);
    const id = native.createCheckout.mock.calls[0][1];
    let finishNative!: () => void;
    native.runCheckoutServerUpdate.mockReturnValue(
      new Promise<void>((resolve) => {
        finishNative = resolve;
      })
    );
    native.completeCheckoutServerUpdate.mockImplementation(async () => {
      finishNative();
    });
    const callback = jest.fn(async () => undefined);
    const update = checkout.runServerUpdate(callback);
    await Promise.resolve();
    const operationId = native.runCheckoutServerUpdate.mock.calls[0][1];
    emit('checkoutServerUpdateRequested', {
      controllerId: 'other',
      operationId,
    });
    emit('checkoutServerUpdateRequested', {
      controllerId: id,
      operationId: 'other',
    });
    expect(callback).not.toHaveBeenCalled();
    emit('checkoutServerUpdateRequested', {
      controllerId: id,
      operationId,
    });
    await update;
    expect(callback).toHaveBeenCalledTimes(1);
    expect(native.completeCheckoutServerUpdate).toHaveBeenCalledWith(
      id,
      operationId,
      null
    );
    await checkout.destroy();
  });

  it('omits the customer-facing message when the server update callback fails', async () => {
    const checkout = await createCheckout(client(), options);
    const nativeError = Object.assign(new Error('Server failed'), {
      code: 'Failed',
      userInfo: { localizedMessage: 'Something went wrong' },
    });
    let rejectNative!: (error: Error) => void;
    native.runCheckoutServerUpdate.mockReturnValue(
      new Promise<void>((_, reject) => {
        rejectNative = reject;
      })
    );
    native.completeCheckoutServerUpdate.mockImplementation(async () => {
      rejectNative(nativeError);
    });
    const update = checkout.runServerUpdate(async () => {
      throw new Error('Server failed');
    });
    await Promise.resolve();
    emit('checkoutServerUpdateRequested', {
      controllerId: native.createCheckout.mock.calls[0][1],
      operationId: native.runCheckoutServerUpdate.mock.calls[0][1],
    });
    await expect(update).rejects.toMatchObject({
      message: 'Server failed',
    });
    expect(nativeError.userInfo).not.toHaveProperty('localizedMessage');
    expect(listeners.get('checkoutServerUpdateRequested')?.size).toBe(0);
    await checkout.destroy();
  });

  it('cleans up after native server update failure and ignores a late callback', async () => {
    const checkout = await createCheckout(client(), options);
    let finishCallback!: () => void;
    native.runCheckoutServerUpdate.mockRejectedValue(
      Object.assign(new Error('Native update failed'), {
        userInfo: { localizedMessage: 'Something went wrong' },
      })
    );
    const callback = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          finishCallback = resolve;
        })
    );
    const update = checkout.runServerUpdate(callback);
    await Promise.resolve();
    emit('checkoutServerUpdateRequested', {
      controllerId: native.createCheckout.mock.calls[0][1],
      operationId: native.runCheckoutServerUpdate.mock.calls[0][1],
    });
    await expect(update).rejects.toMatchObject({
      message: 'Native update failed',
      localizedMessage: 'Something went wrong',
    });
    finishCallback();
    await Promise.resolve();
    await Promise.resolve();
    expect(native.completeCheckoutServerUpdate).not.toHaveBeenCalled();
    expect(listeners.get('checkoutServerUpdateRequested')?.size).toBe(0);
    await checkout.destroy();
  });

  it('rejects if native cannot receive the server update result', async () => {
    const checkout = await createCheckout(client(), options);
    native.runCheckoutServerUpdate.mockReturnValue(new Promise(() => {}));
    native.completeCheckoutServerUpdate.mockRejectedValue(
      new Error('Bridge unavailable')
    );
    const update = checkout.runServerUpdate(async () => undefined);
    await Promise.resolve();
    emit('checkoutServerUpdateRequested', {
      controllerId: native.createCheckout.mock.calls[0][1],
      operationId: native.runCheckoutServerUpdate.mock.calls[0][1],
    });
    await expect(update).rejects.toMatchObject({
      message: 'Bridge unavailable',
    });
    expect(listeners.get('checkoutServerUpdateRequested')?.size).toBe(0);
    await checkout.destroy();
  });

  it('presents the Payment Element and resolves at once', async () => {
    const checkout = await createCheckout(client(), options);
    await checkout.paymentElement!.present();
    expect(native.presentCheckoutPaymentElement).toHaveBeenCalledWith(
      native.createCheckout.mock.calls[0][1]
    );
    await checkout.destroy();
  });

  it('maps native completed to succeeded and never throws from confirm', async () => {
    const checkout = await createCheckout(client(), options);
    native.confirmCheckout.mockResolvedValueOnce({
      status: 'completed',
      paymentStatus: 'paid',
    });
    await expect(checkout.confirm()).resolves.toEqual({
      status: 'succeeded',
      paymentStatus: 'paid',
    });
    native.confirmCheckout.mockResolvedValueOnce({ status: 'canceled' });
    await expect(checkout.confirm()).resolves.toEqual({ status: 'canceled' });
    native.confirmCheckout.mockResolvedValueOnce({
      status: 'failed',
      error: { code: 'Failed', message: 'Payment declined' },
    });
    await expect(checkout.confirm()).resolves.toMatchObject({
      status: 'failed',
      error: expect.any(StripeError),
    });
    native.confirmCheckout.mockResolvedValueOnce({ status: 'completed' });
    await expect(checkout.confirm()).resolves.toMatchObject({
      status: 'failed',
      error: {
        message:
          'Stripe reported Checkout completed without a known payment status. Check the Checkout Session status before retrying.',
      },
    });
    native.confirmCheckout.mockRejectedValueOnce(
      Object.assign(
        new Error('A Checkout confirmation is already in progress.'),
        {
          code: 'Failed',
        }
      )
    );
    await expect(checkout.confirm()).resolves.toMatchObject({
      status: 'failed',
    });
    native.confirmCheckout.mockRejectedValueOnce(
      Object.assign(new Error('Canceled'), {
        code: 'Canceled',
        userInfo: { localizedMessage: 'The customer canceled' },
      })
    );
    await expect(checkout.confirm()).resolves.toMatchObject({
      status: 'failed',
      error: {
        name: 'CanceledError',
        code: 'Canceled',
        localizedMessage: 'The customer canceled',
      },
    });
    await checkout.destroy();
    await expect(checkout.confirm()).resolves.toMatchObject({
      status: 'failed',
      error: { message: 'This Checkout controller was destroyed.' },
    });
  });

  it('does not send onResult and exposes Express Checkout only when a wallet is available', async () => {
    const onResult = jest.fn();
    native.createCheckout.mockResolvedValueOnce({ session });
    const unavailable = await createCheckout(client(), {
      ...options,
      expressCheckoutElement: { onResult },
    });
    expect(native.createCheckout.mock.calls[0][0]).toEqual({
      clientSecret: 'cs_test_secret',
      returnURL: 'example://checkout',
      paymentElement: {},
      expressCheckoutElement: {},
    });
    expect(unavailable.expressCheckoutElement).toBeNull();
    await unavailable.destroy();

    const walletSession: CheckoutSession = {
      ...session,
      availableExpressCheckoutPaymentMethods: {
        applePay: { available: false, type: 'apple_pay' },
        googlePay: { available: true, type: 'google_pay' },
        link: { available: false, type: 'link' },
      },
    };
    native.createCheckout.mockResolvedValueOnce({ session: walletSession });
    const available = await createCheckout(client(), {
      ...options,
      expressCheckoutElement: {
        googlePay: { buttonType: 'pay' },
        onResult,
      },
    });
    expect(
      native.createCheckout.mock.calls[1][0].expressCheckoutElement
    ).toEqual({ googlePay: { buttonType: 'pay' } });
    expect(available.expressCheckoutElement).not.toBeNull();
    const handle = available.expressCheckoutElement;
    emit('checkoutControllerDidUpdate', {
      controllerId: native.createCheckout.mock.calls[1][1],
      status: 'ready',
      session: walletSession,
    });
    expect(available.expressCheckoutElement).toBe(handle);
    emit('checkoutControllerDidUpdate', {
      controllerId: native.createCheckout.mock.calls[1][1],
      status: 'ready',
      session,
    });
    expect(available.expressCheckoutElement).toBeNull();
    emit('checkoutControllerDidUpdate', {
      controllerId: native.createCheckout.mock.calls[1][1],
      status: 'ready',
      session: walletSession,
    });
    expect(available.expressCheckoutElement).toBe(handle);
    await available.destroy();

    native.createCheckout.mockResolvedValueOnce({ session: walletSession });
    const omitted = await createCheckout(client(), options);
    expect(omitted.expressCheckoutElement).toBeNull();
    await omitted.destroy();
  });

  it('maps Express Checkout completed to succeeded and ignores another controller', async () => {
    const onResult = jest.fn();
    const otherResult = jest.fn();
    const walletSession: CheckoutSession = {
      ...session,
      availableExpressCheckoutPaymentMethods: {
        applePay: { available: true, type: 'apple_pay' },
        googlePay: { available: false, type: 'google_pay' },
        link: { available: false, type: 'link' },
      },
    };
    native.createCheckout.mockResolvedValue({ session: walletSession });
    const first = await createCheckout(client(), {
      ...options,
      expressCheckoutElement: { onResult },
    });
    const second = await createCheckout(client(), {
      ...options,
      expressCheckoutElement: { onResult: otherResult },
    });
    const firstId = native.createCheckout.mock.calls[0][1];
    emit('checkoutExpressCheckoutDidComplete', {
      controllerId: firstId,
      result: { status: 'completed', paymentStatus: 'paid' },
    });
    expect(onResult).toHaveBeenCalledWith({
      status: 'succeeded',
      paymentStatus: 'paid',
    });
    emit('checkoutExpressCheckoutDidComplete', {
      controllerId: firstId,
      result: { status: 'canceled' },
    });
    expect(onResult).toHaveBeenLastCalledWith({ status: 'canceled' });
    expect(otherResult).not.toHaveBeenCalled();
    await first.destroy();
    emit('checkoutExpressCheckoutDidComplete', {
      controllerId: firstId,
      result: { status: 'canceled' },
    });
    expect(onResult).toHaveBeenCalledTimes(2);
    await second.destroy();
  });

  it('does not expose a Payment Element that was not configured', async () => {
    const checkout = await createCheckout(client(), {
      clientSecret: 'cs_test_secret',
      returnURL: 'example://checkout',
    });
    expect(checkout.paymentElement).toBeNull();
    await checkout.destroy();
  });

  it('sends defaults, merchant name, and style to native', async () => {
    const defaults = { email: 'ada@example.com', phone: '555' };
    const checkout = await createCheckout(client(), {
      ...options,
      defaults,
      merchantDisplayName: 'Example Ltd.',
      style: 'alwaysDark',
    });
    expect(native.createCheckout.mock.calls[0][0]).toEqual({
      clientSecret: 'cs_test_secret',
      returnURL: 'example://checkout',
      paymentElement: {},
      defaults,
      merchantDisplayName: 'Example Ltd.',
      style: 'alwaysDark',
    });
    await checkout.destroy();
  });

  it('throws when native create resolves an error payload', async () => {
    native.createCheckout.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'Invalid client secret' },
    });
    await expect(createCheckout(client(), options)).rejects.toMatchObject({
      message: 'Invalid client secret',
    });
    expect(listeners.get('checkoutControllerDidUpdate')?.size ?? 0).toBe(0);
  });

  it('destroys native Checkout when create returns no session', async () => {
    native.createCheckout.mockResolvedValueOnce({ session: null });
    await expect(createCheckout(client(), options)).rejects.toMatchObject({
      message: 'Checkout did not return a session.',
    });
    expect(native.destroyCheckout).toHaveBeenCalledWith(
      native.createCheckout.mock.calls[0][1]
    );
    expect(listeners.get('checkoutControllerDidUpdate')?.size ?? 0).toBe(0);
  });

  it('throws when native create returns a non-object', async () => {
    native.createCheckout.mockResolvedValueOnce(['not', 'a', 'session']);
    await expect(createCheckout(client(), options)).rejects.toMatchObject({
      message: 'Checkout did not return a session.',
    });
    expect(native.destroyCheckout).toHaveBeenCalledTimes(1);
  });

  it('maps a rejected native create and removes listeners', async () => {
    native.createCheckout.mockRejectedValueOnce(
      Object.assign(new Error('Expired secret'), { code: 'Failed' })
    );
    await expect(createCheckout(client(), options)).rejects.toMatchObject({
      message: 'Expired secret',
    });
    expect(listeners.get('checkoutControllerDidUpdate')?.size ?? 0).toBe(0);
  });

  it('maps a string rejection from native create', async () => {
    native.createCheckout.mockRejectedValueOnce('network down');
    await expect(createCheckout(client(), options)).rejects.toMatchObject({
      message: 'network down',
    });
  });

  it('maps a web-unsupported rejection from native create', async () => {
    native.createCheckout.mockRejectedValueOnce(
      new StripeWebUnsupportedError('createCheckout')
    );
    await expect(createCheckout(client(), options)).rejects.toMatchObject({
      name: 'FailedError',
      message:
        '@stripe/react-native-core: createCheckout is not supported on web. The Stripe React Native SDK supports iOS and Android only.',
    });
  });

  it('maps confirm results that carry an error or an unknown status', async () => {
    const checkout = await createCheckout(client(), options);
    native.confirmCheckout.mockResolvedValueOnce({
      error: { code: 'Failed', message: 'Card declined' },
    });
    await expect(checkout.confirm()).resolves.toMatchObject({
      status: 'failed',
      error: { message: 'Card declined' },
    });
    native.confirmCheckout.mockResolvedValueOnce({
      status: 'failed',
    });
    await expect(checkout.confirm()).resolves.toMatchObject({
      status: 'failed',
      error: expect.any(StripeError),
    });
    native.confirmCheckout.mockResolvedValueOnce({ status: 'processing' });
    await expect(checkout.confirm()).resolves.toMatchObject({
      status: 'failed',
      error: { message: 'The operation failed' },
    });
    native.confirmCheckout.mockResolvedValueOnce(null);
    await expect(checkout.confirm()).resolves.toMatchObject({
      status: 'failed',
      error: { message: 'The operation failed' },
    });
    native.confirmCheckout.mockResolvedValueOnce({
      status: 'succeeded',
      paymentStatus: 'noPaymentRequired',
    });
    await expect(checkout.confirm()).resolves.toEqual({
      status: 'succeeded',
      paymentStatus: 'noPaymentRequired',
    });
    await checkout.destroy();
  });

  it('ignores an unknown controller status and later updates after destroy', async () => {
    const checkout = await createCheckout(client(), options);
    const id = native.createCheckout.mock.calls[0][1];
    emit('checkoutControllerDidUpdate', {
      controllerId: id,
      status: 'paused',
      session: { ...session, email: 'kept@example.com' },
    });
    expect(checkout.status).toBe('ready');
    expect(checkout.session).toEqual({
      ...session,
      email: 'kept@example.com',
    });
    emit('checkoutControllerDidUpdate', {
      controllerId: id,
      status: 'destroyed',
      session,
    });
    expect(checkout.status).toBe('destroyed');
    emit('checkoutControllerDidUpdate', {
      controllerId: id,
      status: 'updating',
      session: { ...session, email: 'after-destroyed@example.com' },
    });
    expect(checkout.status).toBe('destroyed');
    expect(checkout.session).toEqual(session);
    await expect(checkout.updateEmail('ada@example.com')).rejects.toMatchObject(
      {
        message: 'This Checkout controller was destroyed.',
      }
    );
    await expect(checkout.destroy()).resolves.toBeUndefined();
  });

  it('rejects mutations after destroy and reuses the destroy promise', async () => {
    const checkout = await createCheckout(client(), options);
    const first = checkout.destroy();
    const second = checkout.destroy();
    expect(second).toBe(first);
    await first;
    expect(native.destroyCheckout).toHaveBeenCalledTimes(1);
    await expect(checkout.updateEmail('ada@example.com')).rejects.toMatchObject(
      {
        message: 'This Checkout controller was destroyed.',
      }
    );
    await expect(checkout.destroy()).resolves.toBeUndefined();
    expect(native.destroyCheckout).toHaveBeenCalledTimes(1);
  });

  it('maps a native destroy failure', async () => {
    const checkout = await createCheckout(client(), options);
    native.destroyCheckout.mockRejectedValueOnce(
      Object.assign(new Error('Destroy failed'), { code: 'Failed' })
    );
    await expect(checkout.destroy()).rejects.toMatchObject({
      message: 'Destroy failed',
    });
  });

  it('listens for Checkout events on DeviceEventEmitter on Android', async () => {
    const original = Platform.OS;
    Platform.OS = 'android';
    const addListener = jest.spyOn(DeviceEventEmitter, 'addListener');
    try {
      const checkout = await createCheckout(client(), options);
      expect(addListener).toHaveBeenCalledWith(
        'checkoutControllerDidUpdate',
        expect.any(Function)
      );
      const id = native.createCheckout.mock.calls[0][1];
      DeviceEventEmitter.emit('checkoutControllerDidUpdate', {
        controllerId: id,
        status: 'updating',
        session: { ...session, email: 'android@example.com' },
      });
      expect(checkout.status).toBe('updating');
      expect(checkout.session).toEqual({
        ...session,
        email: 'android@example.com',
      });
      await checkout.destroy();
    } finally {
      Platform.OS = original;
      addListener.mockRestore();
    }
  });

  it('notifies listeners when a native session or status event arrives', async () => {
    const checkout = await createCheckout(client(), options);
    const binding = checkoutBinding(checkout);
    expect(binding).not.toBeNull();
    const listener = jest.fn();
    const unsubscribe = binding!.subscribe(listener);
    emit('checkoutControllerDidUpdate', {
      controllerId: native.createCheckout.mock.calls[0][1],
      status: 'updating',
      session: { ...session, email: 'native@example.com' },
    });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(checkout.status).toBe('updating');
    unsubscribe();
    await checkout.destroy();
    expect(binding!.destroyed).toBe(true);
  });
});
