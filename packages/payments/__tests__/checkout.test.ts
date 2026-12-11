import {
  DeviceEventEmitter,
  NativeEventEmitter,
  Platform,
  TurboModuleRegistry,
} from 'react-native';
import {
  FailedError,
  TimeoutError,
  createStripeClient,
  installStripeClient,
  resolveClientArgs,
  type StripeClient,
} from '@stripe/react-native-core';
import { createCheckout } from '../checkout';
import type { CheckoutSession, CreateCheckoutOptions } from '../src/checkout';

jest.mock('@stripe/react-native-core', () => {
  const actual = jest.requireActual('@stripe/react-native-core');
  return {
    ...actual,
    installStripeClient: jest.fn(async () => undefined),
  };
});

const install = installStripeClient as jest.MockedFunction<
  typeof installStripeClient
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

const zero = { amount: '$0.00', minorUnitsAmount: 0 };
const totals = {
  subtotal: zero,
  taxExclusive: zero,
  taxInclusive: zero,
  discount: zero,
  total: { amount: '$10.00', minorUnitsAmount: 1000 },
};
const discountAmounts = [
  { ...zero, displayName: 'Promo', promotionCode: 'SAVE', percentOff: 10 },
];
const orderSummaryItems = [
  {
    type: 'one_time_price' as const,
    key: 'line',
    items: [
      {
        key: 'item',
        displayName: 'Hat',
        images: [],
        unitAmount: zero,
        quantity: 1,
        amountDetails: {
          total: zero,
          subtotal: zero,
          taxInclusive: zero,
          taxExclusive: zero,
        },
      },
    ],
  },
];

const session: CheckoutSession = {
  id: 'cs_test',
  availableExpressCheckoutPaymentMethods: {
    applePay: { available: false, type: 'apple_pay' },
    googlePay: { available: false, type: 'google_pay' },
    link: { available: false, type: 'link' },
  },
  livemode: false,
  currency: 'usd',
  orderSummaryItems,
  discountAmounts,
  totals,
  status: { type: 'open' },
};

const options: CreateCheckoutOptions = {
  clientSecret: 'cs_test_secret',
  returnURL: 'example://checkout',
  paymentElement: {},
};

function client(): StripeClient {
  return createStripeClient({ publishableKey: 'pk_checkout' });
}

function emit(name: string, event: Record<string, unknown>) {
  DeviceEventEmitter.emit(name, event);
}

function controllerId(): string {
  return native.createCheckout.mock.calls[0][1];
}

function captureIosEvents(): (
  name: string,
  payload: Record<string, unknown>
) => void {
  Platform.OS = 'ios';
  const handlers = new Map<
    string,
    Array<(payload: Record<string, unknown>) => void>
  >();
  jest
    .spyOn(NativeEventEmitter.prototype, 'addListener')
    .mockImplementation((event, handler) => {
      const name = event as string;
      const list = handlers.get(name) ?? [];
      list.push(handler as (payload: Record<string, unknown>) => void);
      handlers.set(name, list);
      return { remove: jest.fn() } as never;
    });
  return (name, payload) => {
    handlers.get(name)?.forEach((handler) => handler(payload));
  };
}

beforeEach(() => {
  Platform.OS = 'android';
  install.mockReset();
  install.mockResolvedValue(undefined);
  Object.values(native).forEach((method) => method.mockReset());
  native.createCheckout.mockResolvedValue({ session });
  native.updateCheckoutEmail.mockResolvedValue(undefined);
  native.updateCheckoutShippingAddress.mockResolvedValue(undefined);
  native.applyCheckoutPromotionCode.mockResolvedValue(undefined);
  native.removeCheckoutPromotionCode.mockResolvedValue(undefined);
  native.clearCheckoutPaymentOption.mockResolvedValue(undefined);
  native.confirmCheckout.mockResolvedValue({
    status: 'completed',
    paymentStatus: 'paid',
  });
  native.presentCheckoutPaymentElement.mockResolvedValue(undefined);
  native.destroyCheckout.mockResolvedValue(undefined);
  native.runCheckoutServerUpdate.mockResolvedValue(undefined);
  native.completeCheckoutServerUpdate.mockResolvedValue(undefined);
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
  DeviceEventEmitter.removeAllListeners(
    'checkoutControllerDidSelectPaymentOption'
  );
  DeviceEventEmitter.removeAllListeners('checkoutServerUpdateRequested');
  jest.restoreAllMocks();
});

describe('createCheckout', () => {
  it('passes the client map and keeps the native session snapshot', async () => {
    const stripe = client();
    const checkout = await createCheckout(stripe, options);
    expect(install).not.toHaveBeenCalled();
    expect(native.createCheckout).toHaveBeenCalledWith(
      {
        clientSecret: 'cs_test_secret',
        returnURL: 'example://checkout',
        paymentElement: {},
      },
      expect.stringMatching(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
      ),
      resolveClientArgs(stripe)
    );
    expect(checkout.session).toBe(session);
    expect(checkout.session.totals).toBe(totals);
    expect(checkout.session.discountAmounts).toBe(discountAmounts);
    expect(checkout.session.orderSummaryItems).toBe(orderSummaryItems);
    expect(checkout.currencySelectorElement).toBeNull();
    await checkout.destroy();
  });

  it('surfaces a client mismatch from an Android rejection', async () => {
    const rejected = new Error(
      'Checkout on Android can only use the installed Stripe client.'
    );
    Object.assign(rejected, {
      code: 'Failed',
      userInfo: {
        stripeErrorCode: 'client_mismatch',
        localizedMessage: 'Shown to the customer',
      },
    });
    native.createCheckout.mockRejectedValueOnce(rejected);
    await expect(createCheckout(client(), options)).rejects.toMatchObject({
      code: 'Failed',
      stripeErrorCode: 'client_mismatch',
      localizedMessage: 'Shown to the customer',
      message: 'Checkout on Android can only use the installed Stripe client.',
    });
  });

  it('surfaces client_mismatch when Android rejects confirm', async () => {
    const checkout = await createCheckout(client(), options);
    const rejected = new Error(
      'Checkout on Android can only use the installed Stripe client.'
    );
    Object.assign(rejected, {
      code: 'Failed',
      userInfo: {
        stripeErrorCode: 'client_mismatch',
        localizedMessage: 'Shown to the customer',
      },
    });
    native.confirmCheckout.mockRejectedValueOnce(rejected);
    await expect(checkout.confirm()).rejects.toMatchObject({
      code: 'Failed',
      stripeErrorCode: 'client_mismatch',
      localizedMessage: 'Shown to the customer',
      message: 'Checkout on Android can only use the installed Stripe client.',
    });
  });

  it('drops checkout-only flags and callback functions from the native payload', async () => {
    const onSelectPaymentOption = jest.fn();
    const checkout = await createCheckout(client(), {
      ...options,
      merchantDisplayName: 'Example Ltd.',
      paymentElement: {
        appearance: { colors: { primary: '#fff' } },
        paymentMethodOrder: ['card', 'cashapp'],
        rowSelectionBehavior: {
          type: 'immediateAction',
          onSelectPaymentOption,
        },
      },
      adaptivePricing: { allowed: true },
      shippingAddressElement: { title: 'Ship' },
      expressCheckoutElement: { onResult: jest.fn() },
    } as CreateCheckoutOptions);
    expect(native.createCheckout).toHaveBeenCalledWith(
      {
        clientSecret: 'cs_test_secret',
        returnURL: 'example://checkout',
        merchantDisplayName: 'Example Ltd.',
        paymentElement: {
          appearance: { colors: { primary: '#fff' } },
          paymentMethodOrder: ['card', 'cashapp'],
          rowSelectionBehavior: { type: 'immediateAction' },
        },
      },
      expect.any(String),
      resolveClientArgs(client())
    );
    const payload = native.createCheckout.mock.calls[0][0];
    expect(payload).not.toHaveProperty('adaptivePricing');
    expect(payload).not.toHaveProperty('shippingAddressElement');
    expect(payload).not.toHaveProperty('expressCheckoutElement');
    emit('checkoutControllerDidSelectPaymentOption', {
      controllerId: 'other',
    });
    expect(onSelectPaymentOption).not.toHaveBeenCalled();
    emit('checkoutControllerDidSelectPaymentOption', {
      controllerId: controllerId(),
    });
    expect(onSelectPaymentOption).toHaveBeenCalledTimes(1);
    await checkout.destroy();
    emit('checkoutControllerDidSelectPaymentOption', {
      controllerId: controllerId(),
    });
    expect(onSelectPaymentOption).toHaveBeenCalledTimes(1);
  });

  it('keeps one currency selector when native reports it available', async () => {
    native.createCheckout.mockResolvedValueOnce({
      session,
      isCurrencySelectorAvailable: true,
    });
    const checkout = await createCheckout(client(), {
      ...options,
      currencySelectorElement: {
        appearance: { labelContent: 'currencyCode' },
      },
    });
    expect(
      native.createCheckout.mock.calls[0][0].currencySelectorElement
    ).toEqual({ appearance: { labelContent: 'currencyCode' } });
    const selector = checkout.currencySelectorElement;
    const element = checkout.paymentElement;
    expect(selector).toEqual({});
    emit('checkoutControllerDidUpdate', {
      controllerId: controllerId(),
      status: 'updating',
      session: { ...session, email: 'a@example.com' },
    });
    expect(checkout.currencySelectorElement).toBe(selector);
    expect(checkout.paymentElement).toBe(element);
    expect(checkout.status).toBe('updating');
    expect(checkout.session.email).toBe('a@example.com');
    await checkout.destroy();
  });

  it('leaves the currency selector null when it was not configured or native hid it', async () => {
    native.createCheckout.mockResolvedValueOnce({
      session,
      isCurrencySelectorAvailable: true,
    });
    const unconfigured = await createCheckout(client(), options);
    expect(unconfigured.currencySelectorElement).toBeNull();
    native.createCheckout.mockResolvedValueOnce({
      session,
      isCurrencySelectorAvailable: false,
    });
    const hidden = await createCheckout(client(), {
      ...options,
      currencySelectorElement: {},
    });
    expect(hidden.currencySelectorElement).toBeNull();
    await unconfigured.destroy();
    await hidden.destroy();
  });

  it('ignores another controller and an unknown status', async () => {
    const checkout = await createCheckout(client(), options);
    const element = checkout.paymentElement;
    emit('checkoutControllerDidUpdate', {
      controllerId: 'other',
      status: 'updating',
      session: { ...session, email: 'other@example.com' },
    });
    emit('checkoutControllerDidUpdate', {
      controllerId: controllerId(),
      status: 'bogus',
      session: { ...session, email: 'kept@example.com' },
    });
    emit('checkoutControllerDidUpdate', {
      controllerId: controllerId(),
      status: 'updating',
      session: null,
    });
    expect(checkout.status).toBe('updating');
    expect(checkout.session.email).toBe('kept@example.com');
    expect(checkout.paymentElement).toBe(element);
    await checkout.destroy();
    emit('checkoutControllerDidUpdate', {
      controllerId: controllerId(),
      status: 'ready',
      session,
    });
    expect(checkout.status).toBe('destroyed');
  });

  it('forwards mutations and trims promotion codes', async () => {
    const checkout = await createCheckout(client(), options);
    const id = controllerId();
    await checkout.updateEmail(null);
    await checkout.updateShippingAddress({
      name: 'Jane',
      address: { country: 'US', postalCode: '94107' },
    });
    await checkout.applyPromotionCode('  SAVE  ');
    await checkout.removePromotionCode();
    await checkout.clearPaymentOption();
    expect(native.updateCheckoutEmail).toHaveBeenCalledWith(id, null);
    expect(native.updateCheckoutShippingAddress).toHaveBeenCalledWith(id, {
      name: 'Jane',
      address: { country: 'US', postalCode: '94107' },
    });
    expect(native.applyCheckoutPromotionCode).toHaveBeenCalledWith(id, 'SAVE');
    expect(native.removeCheckoutPromotionCode).toHaveBeenCalledWith(id);
    expect(native.clearCheckoutPaymentOption).toHaveBeenCalledWith(id);
    await checkout.destroy();
    await expect(checkout.updateEmail('a@example.com')).rejects.toMatchObject({
      code: 'Failed',
      message: 'This Checkout controller was destroyed.',
    });
    expect(native.updateCheckoutEmail).toHaveBeenCalledTimes(1);
    await checkout.destroy();
    expect(native.destroyCheckout).toHaveBeenCalledTimes(1);
  });

  it.each(['paid', 'unpaid', 'noPaymentRequired'] as const)(
    'maps a completed confirmation to succeeded %s',
    async (paymentStatus) => {
      native.confirmCheckout.mockResolvedValueOnce({
        status: 'completed',
        paymentStatus,
      });
      const checkout = await createCheckout(client(), options);
      await expect(checkout.confirm()).resolves.toEqual({
        status: 'succeeded',
        paymentStatus,
      });
      await checkout.destroy();
    }
  );

  it('maps a native succeeded status and a nested failed error', async () => {
    const checkout = await createCheckout(client(), options);
    native.confirmCheckout.mockResolvedValueOnce({
      status: 'succeeded',
      paymentStatus: 'unpaid',
    });
    await expect(checkout.confirm()).resolves.toEqual({
      status: 'succeeded',
      paymentStatus: 'unpaid',
    });
    native.confirmCheckout.mockResolvedValueOnce({
      status: 'failed',
      error: {
        code: 'Failed',
        message: 'Card declined',
        localizedMessage: 'Your card was declined',
      },
    });
    const failed = await checkout.confirm();
    expect(failed).toEqual({
      status: 'failed',
      error: expect.any(FailedError),
    });
    if (failed.status === 'failed') {
      expect(failed.error).toMatchObject({
        code: 'Failed',
        message: 'Card declined',
        localizedMessage: 'Your card was declined',
      });
    }
    native.confirmCheckout.mockResolvedValueOnce('nope');
    await expect(checkout.confirm()).rejects.toMatchObject({
      code: 'Failed',
      message: 'nope',
    });
    await checkout.destroy();
  });

  it('forwards defaults and style and leaves unset payment element options off the native payload', async () => {
    const defaults = {
      email: 'jenny@example.com',
      phone: '555',
      billingDetails: { name: 'Jenny', address: { country: 'US' } },
    };
    const checkout = await createCheckout(client(), {
      clientSecret: options.clientSecret,
      returnURL: options.returnURL,
      defaults,
      style: 'alwaysDark',
    });
    expect(native.createCheckout).toHaveBeenCalledWith(
      {
        clientSecret: 'cs_test_secret',
        returnURL: 'example://checkout',
        defaults,
        style: 'alwaysDark',
      },
      expect.any(String),
      resolveClientArgs(client())
    );
    await checkout.destroy();
  });

  it('maps canceled and failed confirmations without an error envelope', async () => {
    const checkout = await createCheckout(client(), options);
    native.confirmCheckout.mockResolvedValueOnce({ status: 'canceled' });
    await expect(checkout.confirm()).resolves.toEqual({ status: 'canceled' });
    native.confirmCheckout.mockResolvedValueOnce({
      status: 'failed',
      code: 'Failed',
      message: 'Card declined',
      localizedMessage: 'Your card was declined',
    });
    const failed = await checkout.confirm();
    expect(failed).toMatchObject({
      status: 'failed',
      error: expect.any(FailedError),
    });
    if (failed.status === 'failed') {
      expect(failed.error).toMatchObject({
        code: 'Failed',
        message: 'Card declined',
        localizedMessage: 'Your card was declined',
      });
      expect(failed).not.toHaveProperty('code');
    }
    native.confirmCheckout.mockResolvedValueOnce({
      status: 'completed',
      paymentStatus: 'processing',
    });
    await expect(checkout.confirm()).rejects.toMatchObject({
      code: 'Failed',
      message: 'The operation failed',
    });
    await checkout.destroy();
  });

  it('throws StripeError when native rejects a mutation or confirm', async () => {
    const checkout = await createCheckout(client(), options);
    native.confirmCheckout.mockRejectedValueOnce({
      code: 'Timeout',
      message: 'The payment has timed out.',
    });
    await expect(checkout.confirm()).rejects.toBeInstanceOf(TimeoutError);
    native.updateCheckoutEmail.mockRejectedValueOnce({
      code: 'Canceled',
      message: 'The operation was canceled',
    });
    await expect(checkout.updateEmail('a@example.com')).rejects.toMatchObject({
      code: 'Canceled',
      message: 'The operation was canceled',
    });
    await checkout.paymentElement.present();
    expect(native.presentCheckoutPaymentElement).toHaveBeenCalledWith(
      controllerId()
    );
    await checkout.destroy();
  });

  it('runs the server update callback for the matching operation only', async () => {
    let resolveNative: () => void = () => undefined;
    native.runCheckoutServerUpdate.mockReturnValue(
      new Promise<void>((resolve) => {
        resolveNative = resolve;
      })
    );
    native.completeCheckoutServerUpdate.mockImplementation(async () => {
      resolveNative();
    });
    const checkout = await createCheckout(client(), options);
    const callback = jest.fn(async () => {
      throw new Error('Server failed');
    });
    const pending = checkout.runServerUpdate(callback);
    const operationId = native.runCheckoutServerUpdate.mock.calls[0][1];
    expect(callback).not.toHaveBeenCalled();
    emit('checkoutServerUpdateRequested', {
      controllerId: 'other',
      operationId,
    });
    emit('checkoutServerUpdateRequested', {
      controllerId: controllerId(),
      operationId: 'other',
    });
    emit('checkoutServerUpdateRequested', {
      controllerId: controllerId(),
      operationId,
    });
    await pending;
    expect(callback).toHaveBeenCalledTimes(1);
    expect(native.completeCheckoutServerUpdate).toHaveBeenCalledWith(
      controllerId(),
      operationId,
      'Server failed'
    );
    expect(native.runCheckoutServerUpdate.mock.calls[0]).toHaveLength(2);
    await checkout.destroy();
  });

  it('completes a successful server update with a null error once', async () => {
    let resolveNative: () => void = () => undefined;
    native.runCheckoutServerUpdate.mockReturnValue(
      new Promise<void>((resolve) => {
        resolveNative = resolve;
      })
    );
    native.completeCheckoutServerUpdate.mockImplementation(async () => {
      resolveNative();
    });
    const checkout = await createCheckout(client(), options);
    const callback = jest.fn(async () => undefined);
    const pending = checkout.runServerUpdate(callback);
    const operationId = native.runCheckoutServerUpdate.mock.calls[0][1];
    emit('checkoutServerUpdateRequested', {
      controllerId: controllerId(),
      operationId,
    });
    emit('checkoutServerUpdateRequested', {
      controllerId: controllerId(),
      operationId,
    });
    await pending;
    expect(callback).toHaveBeenCalledTimes(1);
    expect(native.completeCheckoutServerUpdate).toHaveBeenCalledTimes(1);
    expect(native.completeCheckoutServerUpdate).toHaveBeenCalledWith(
      controllerId(),
      operationId,
      null
    );
    await checkout.destroy();
  });

  it('reports a non-Error server update failure as its string value', async () => {
    let resolveNative: () => void = () => undefined;
    native.runCheckoutServerUpdate.mockReturnValue(
      new Promise<void>((resolve) => {
        resolveNative = resolve;
      })
    );
    native.completeCheckoutServerUpdate.mockImplementation(async () => {
      resolveNative();
    });
    const checkout = await createCheckout(client(), options);
    const pending = checkout.runServerUpdate(async () => {
      throw 'upstream unavailable';
    });
    const operationId = native.runCheckoutServerUpdate.mock.calls[0][1];
    emit('checkoutServerUpdateRequested', {
      controllerId: controllerId(),
      operationId,
    });
    await pending;
    expect(native.completeCheckoutServerUpdate).toHaveBeenCalledWith(
      controllerId(),
      operationId,
      'upstream unavailable'
    );
    await checkout.destroy();
  });

  it('surfaces a native failure from completeCheckoutServerUpdate', async () => {
    native.runCheckoutServerUpdate.mockReturnValue(
      new Promise(() => undefined)
    );
    native.completeCheckoutServerUpdate.mockRejectedValueOnce({
      code: 'Failed',
      message: 'complete failed',
    });
    const checkout = await createCheckout(client(), options);
    const pending = checkout.runServerUpdate(async () => undefined);
    const operationId = native.runCheckoutServerUpdate.mock.calls[0][1];
    emit('checkoutServerUpdateRequested', {
      controllerId: controllerId(),
      operationId,
    });
    await expect(pending).rejects.toMatchObject({
      code: 'Failed',
      message: 'complete failed',
    });
    await checkout.destroy();
  });

  it('drops a server update that finishes after the native operation', async () => {
    let resolveNative: () => void = () => undefined;
    native.runCheckoutServerUpdate.mockReturnValue(
      new Promise<void>((resolve) => {
        resolveNative = resolve;
      })
    );
    let finishUpdate: () => void = () => undefined;
    const checkout = await createCheckout(client(), options);
    const pending = checkout.runServerUpdate(
      () =>
        new Promise<void>((resolve) => {
          finishUpdate = resolve;
        })
    );
    const operationId = native.runCheckoutServerUpdate.mock.calls[0][1];
    emit('checkoutServerUpdateRequested', {
      controllerId: controllerId(),
      operationId,
    });
    await Promise.resolve();
    resolveNative();
    await pending;
    finishUpdate();
    await Promise.resolve();
    expect(native.completeCheckoutServerUpdate).not.toHaveBeenCalled();
    await checkout.destroy();
  });

  it('keeps a native status that arrives before the controller exists', async () => {
    native.createCheckout.mockImplementationOnce(async (_params, id) => {
      emit('checkoutControllerDidUpdate', {
        controllerId: id,
        status: 'updating',
        session: { ...session, email: 'early@example.com' },
      });
      return { session };
    });
    const checkout = await createCheckout(client(), options);
    expect(checkout.status).toBe('updating');
    expect(checkout.session.email).toBeUndefined();
    await checkout.destroy();
  });

  it('maps a rejected destroy to StripeError', async () => {
    const checkout = await createCheckout(client(), options);
    native.destroyCheckout.mockRejectedValueOnce({
      code: 'Failed',
      message: 'destroy failed',
    });
    await expect(checkout.destroy()).rejects.toMatchObject({
      code: 'Failed',
      message: 'destroy failed',
    });
    expect(checkout.status).toBe('destroyed');
    await expect(checkout.destroy()).rejects.toMatchObject({
      message: 'destroy failed',
    });
    expect(native.destroyCheckout).toHaveBeenCalledTimes(1);
  });

  it('throws a StripeError for a null client before native create', async () => {
    await expect(
      createCheckout(null as unknown as StripeClient, options)
    ).rejects.toBeInstanceOf(FailedError);
    await expect(
      createCheckout(null as unknown as StripeClient, options)
    ).rejects.toMatchObject({
      code: 'Failed',
      message: 'createCheckout requires a StripeClient.',
    });
    expect(native.createCheckout).not.toHaveBeenCalled();
    expect(
      DeviceEventEmitter.listenerCount('checkoutControllerDidUpdate')
    ).toBe(0);
    expect(
      DeviceEventEmitter.listenerCount(
        'checkoutControllerDidSelectPaymentOption'
      )
    ).toBe(0);
  });

  it('throws when create does not return a session and destroys that controller', async () => {
    native.createCheckout.mockResolvedValueOnce({});
    await expect(createCheckout(client(), options)).rejects.toMatchObject({
      code: 'Failed',
      message: 'Checkout did not return a session.',
    });
    expect(native.destroyCheckout).toHaveBeenCalledWith(controllerId());
    expect(
      DeviceEventEmitter.listenerCount('checkoutControllerDidUpdate')
    ).toBe(0);
    native.createCheckout.mockRejectedValueOnce({
      code: 'Failed',
      message: 'Unsupported Checkout configuration value `nope` for `style`.',
    });
    await expect(
      createCheckout(client(), { ...options, style: 'alwaysLight' })
    ).rejects.toMatchObject({
      message: 'Unsupported Checkout configuration value `nope` for `style`.',
    });
  });

  it('applies an iOS checkout update from the StripePayments emitter', async () => {
    const emitIos = captureIosEvents();
    const checkout = await createCheckout(client(), options);
    const again = await createCheckout(client(), options);
    const id = native.createCheckout.mock.calls[0][1];
    const secondId = native.createCheckout.mock.calls[1][1];
    emitIos('checkoutControllerDidUpdate', {
      controllerId: id,
      status: 'confirming',
      session: { ...session, email: 'ios@example.com' },
    });
    expect(checkout.status).toBe('confirming');
    expect(checkout.session.email).toBe('ios@example.com');
    emitIos('checkoutControllerDidUpdate', {
      controllerId: secondId,
      status: 'updating',
      session: { ...session, email: 'second@example.com' },
    });
    expect(again.status).toBe('updating');
    expect(again.session.email).toBe('second@example.com');
    expect(checkout.session.email).toBe('ios@example.com');
    expect(TurboModuleRegistry.getEnforcing).toHaveBeenCalledWith(
      'StripePayments'
    );
    await checkout.destroy();
    await again.destroy();
  });

  it('delivers an iOS payment option selection to the matching controller', async () => {
    const emitIos = captureIosEvents();
    const onSelectPaymentOption = jest.fn();
    const checkout = await createCheckout(client(), {
      ...options,
      paymentElement: {
        rowSelectionBehavior: {
          type: 'immediateAction',
          onSelectPaymentOption,
        },
      },
    });
    emitIos('checkoutControllerDidSelectPaymentOption', {
      controllerId: 'other',
    });
    expect(onSelectPaymentOption).not.toHaveBeenCalled();
    emitIos('checkoutControllerDidSelectPaymentOption', {
      controllerId: controllerId(),
    });
    expect(onSelectPaymentOption).toHaveBeenCalledTimes(1);
    await checkout.destroy();
  });

  it('completes an iOS server update request with a null error', async () => {
    const emitIos = captureIosEvents();
    let resolveNative: () => void = () => undefined;
    native.runCheckoutServerUpdate.mockReturnValue(
      new Promise<void>((resolve) => {
        resolveNative = resolve;
      })
    );
    native.completeCheckoutServerUpdate.mockImplementation(async () => {
      resolveNative();
    });
    const checkout = await createCheckout(client(), options);
    const callback = jest.fn(async () => undefined);
    const pending = checkout.runServerUpdate(callback);
    const operationId = native.runCheckoutServerUpdate.mock.calls[0][1];
    emitIos('checkoutServerUpdateRequested', {
      controllerId: controllerId(),
      operationId,
    });
    await pending;
    expect(callback).toHaveBeenCalledTimes(1);
    expect(native.completeCheckoutServerUpdate).toHaveBeenCalledWith(
      controllerId(),
      operationId,
      null
    );
    await checkout.destroy();
  });

  it('maps a native server update rejection to StripeError', async () => {
    native.runCheckoutServerUpdate.mockRejectedValueOnce({
      code: 'Failed',
      message: 'server update failed',
    });
    const checkout = await createCheckout(client(), options);
    const callback = jest.fn(async () => undefined);
    await expect(checkout.runServerUpdate(callback)).rejects.toMatchObject({
      code: 'Failed',
      message: 'server update failed',
    });
    expect(callback).not.toHaveBeenCalled();
    await checkout.destroy();
  });

  it('rejects confirm after destroy without calling native', async () => {
    const checkout = await createCheckout(client(), options);
    await checkout.destroy();
    await expect(checkout.confirm()).rejects.toMatchObject({
      code: 'Failed',
      message: 'This Checkout controller was destroyed.',
    });
    expect(native.confirmCheckout).not.toHaveBeenCalled();
  });
});
