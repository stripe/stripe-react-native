import {
  checkoutSession as session,
  checkoutSessionWithExpressWallet as sessionWithWallet,
} from '../__fixtures__/session';
import { addListener } from '../../events';
import NativeStripeSdk from '../../specs/NativeStripeSdkModule';
import type { CheckoutElements } from '../../types/CheckoutElements';
import {
  createCheckoutElements,
  getCheckoutExpressCheckoutElementId,
} from '../createCheckoutElements';

jest.mock('../../events', () => ({ addListener: jest.fn() }));
jest.mock('../../specs/NativeStripeSdkModule', () => ({
  __esModule: true,
  default: {
    createCheckout: jest.fn(),
    destroyCheckout: jest.fn(),
    updateCheckoutEmail: jest.fn(),
    updateCheckoutShippingAddress: jest.fn(),
    applyCheckoutPromotionCode: jest.fn(),
    removeCheckoutPromotionCode: jest.fn(),
    clearCheckoutPaymentOption: jest.fn(),
    clearCheckoutLocalCustomerData: jest.fn(),
    presentCheckoutPaymentElement: jest.fn(),
    confirmCheckout: jest.fn(),
  },
}));

afterEach(() => jest.restoreAllMocks());

const options: CheckoutElements.CreateOptions = {
  clientSecret: 'cs_test_secret',
  returnURL: 'example://checkout',
  paymentElement: {},
};

const listeners = new Map<string, Set<(event: any) => void>>();
const create = NativeStripeSdk.createCheckout as jest.Mock;
const destroy = NativeStripeSdk.destroyCheckout as jest.Mock;
const present = NativeStripeSdk.presentCheckoutPaymentElement as jest.Mock;

function emit(name: string, event: object) {
  listeners.get(name)?.forEach((listener) => listener(event));
}

beforeEach(() => {
  listeners.clear();
  (addListener as jest.Mock)
    .mockReset()
    .mockImplementation((name, listener) => {
      const callbacks = listeners.get(name) ?? new Set();
      listeners.set(name, callbacks);
      callbacks.add(listener);
      return { remove: () => callbacks.delete(listener) };
    });
  for (const method of Object.values(NativeStripeSdk)) {
    (method as jest.Mock).mockReset().mockResolvedValue(undefined);
  }
  create.mockImplementation(async () => ({ session }));
});

it('preserves native session snapshots and their express payment method availability', async () => {
  const controller = await createCheckoutElements(options);
  expect(controller.expressCheckoutElement).toBeNull();
  expect(controller.session).toBe(session);
  expect(addListener).not.toHaveBeenCalledWith(
    'checkoutExpressCheckoutDidComplete',
    expect.any(Function)
  );

  const updated = {
    ...session,
    email: 'updated@example.com',
    availableExpressCheckoutPaymentMethods: {
      ...session.availableExpressCheckoutPaymentMethods,
      link: { available: true, type: 'link' },
    },
  };

  emit('checkoutControllerDidUpdate', {
    controllerId: create.mock.calls[0][1],
    status: 'updating',
    session: updated,
  });
  expect(controller.session).toBe(updated);
  await controller.destroy();
});

it('keeps one nullable Currency Selector handle for the controller lifetime', async () => {
  create.mockResolvedValueOnce({ session, isCurrencySelectorAvailable: true });
  const controller = await createCheckoutElements({
    ...options,
    currencySelectorElement: {},
  });
  expect(controller.currencySelectorElement).not.toBeNull();
  expect(controller.currencySelectorElement).toBe(
    controller.currencySelectorElement
  );
  await controller.destroy();
});

it('keeps initial snapshots and routes updates and selection to the owning controller', async () => {
  const selected = jest.fn();
  const updated = { ...session, email: 'updated@example.com' };
  create.mockImplementationOnce(async (_, controllerId) => {
    emit('checkoutControllerDidUpdate', {
      controllerId,
      status: 'updating',
      session: updated,
    });
    return { session };
  });
  const first = await createCheckoutElements({
    ...options,
    paymentElement: {
      rowSelectionBehavior: {
        type: 'immediateAction',
        onSelectPaymentOption: selected,
      },
    },
  });
  const second = await createCheckoutElements(options);
  const firstId = create.mock.calls[0][1];
  expect(firstId).not.toBe(create.mock.calls[1][1]);
  expect(first.session).toBe(updated);
  expect(first.status).toBe('updating');
  expect(second.session).toBe(session);
  expect(create.mock.calls[0][0].paymentElement.rowSelectionBehavior).toEqual({
    type: 'immediateAction',
  });
  emit('checkoutControllerDidSelectPaymentOption', { controllerId: firstId });
  expect(selected).toHaveBeenCalledTimes(1);
  await first.destroy();
  emit('checkoutControllerDidUpdate', {
    controllerId: firstId,
    status: 'ready',
    session,
  });
  emit('checkoutControllerDidSelectPaymentOption', { controllerId: firstId });
  expect(first.status).toBe('destroyed');
  expect(selected).toHaveBeenCalledTimes(1);
  expect(second.status).toBe('ready');
  await first.destroy();
  expect(destroy).toHaveBeenCalledTimes(1);
  await second.destroy();
});

it('forwards mutations and preserves native errors', async () => {
  const controller = await createCheckoutElements(options);
  const id = create.mock.calls[0][1];
  const address = { address: { country: 'US' } };
  await controller.updateEmail(null);
  await controller.updateShippingAddress(address);
  await controller.applyPromotionCode(' SAVE10 ');
  await controller.removePromotionCode();
  await controller.clearPaymentOption();
  await controller.clearLocalCustomerData();
  expect(NativeStripeSdk.updateCheckoutEmail).toHaveBeenCalledWith(id, null);
  expect(NativeStripeSdk.updateCheckoutShippingAddress).toHaveBeenCalledWith(
    id,
    address
  );
  expect(NativeStripeSdk.applyCheckoutPromotionCode).toHaveBeenCalledWith(
    id,
    'SAVE10'
  );
  expect(NativeStripeSdk.removeCheckoutPromotionCode).toHaveBeenCalledWith(id);
  expect(NativeStripeSdk.clearCheckoutPaymentOption).toHaveBeenCalledWith(id);
  expect(NativeStripeSdk.clearCheckoutLocalCustomerData).toHaveBeenCalledTimes(
    1
  );
  const updateEmail = NativeStripeSdk.updateCheckoutEmail as jest.Mock;
  const canceled = Object.assign(new Error('Canceled'), { code: 'Canceled' });
  updateEmail.mockRejectedValueOnce(canceled);
  await expect(controller.updateEmail(null)).rejects.toBe(canceled);

  // Native sends its customer-facing message in the rejection's userInfo.
  const invalidCode = Object.assign(new Error('No such promotion code'), {
    code: 'Failed',
    userInfo: { localizedMessage: 'This promotion code is invalid.' },
  });
  updateEmail.mockRejectedValueOnce(invalidCode);
  await expect(controller.updateEmail(null)).rejects.toMatchObject({
    code: 'Failed',
    message: 'No such promotion code',
    localizedMessage: 'This promotion code is invalid.',
  });

  updateEmail.mockRejectedValueOnce(new Error('Unknown native error'));
  await expect(controller.updateEmail(null)).rejects.toMatchObject({
    code: 'Failed',
    message: 'Unknown native error',
  });

  const error = Object.assign(new Error('No presenter'), { code: 'Failed' });
  present.mockRejectedValueOnce(error);
  await expect(controller.paymentElement!.present()).rejects.toBe(error);
  await controller.paymentElement!.present();
  await controller.paymentElement!.present();
  expect(present).toHaveBeenCalledTimes(3);
  await controller.destroy();
  await controller.destroy();
  expect(destroy).toHaveBeenCalledTimes(1);
  await expect(controller.paymentElement!.present()).rejects.toThrow(
    'destroyed'
  );
  expect(present).toHaveBeenCalledTimes(3);
});

it('does not expose a Payment Element that was not configured', async () => {
  const controller = await createCheckoutElements({
    ...options,
    paymentElement: undefined,
  });
  expect(controller.paymentElement).toBeNull();
  await controller.destroy();
});

it('removes listeners when creation fails', async () => {
  const error = Object.assign(new Error('Invalid client secret'), {
    code: 'Failed',
    userInfo: { localizedMessage: 'Something went wrong' },
  });
  create.mockRejectedValueOnce(error);
  await expect(createCheckoutElements(options)).rejects.toBe(error);
  expect(error).toMatchObject({ localizedMessage: 'Something went wrong' });
  expect(
    [...listeners.values()].every((callbacks) => callbacks.size === 0)
  ).toBe(true);
});

it('returns native confirmation outcomes and preserves rejection errors', async () => {
  const controller = await createCheckoutElements(options);
  const id = create.mock.calls[0][1];
  const confirm = NativeStripeSdk.confirmCheckout as jest.Mock;
  const failure = { code: 'Failed', message: 'Payment declined' };
  for (const result of [
    { status: 'completed', paymentStatus: 'paid' },
    { status: 'canceled' },
    { status: 'failed', error: failure },
  ]) {
    confirm.mockResolvedValueOnce(result);
    await expect(controller.confirm()).resolves.toBe(result);
    expect(confirm).toHaveBeenLastCalledWith(id);
  }
  const error = Object.assign(new Error('Confirmation already active'), {
    code: 'Failed',
  });
  confirm.mockRejectedValueOnce(error);
  await expect(controller.confirm()).rejects.toBe(error);
  await controller.destroy();
  await expect(controller.confirm()).rejects.toThrow('destroyed');
  expect(confirm).toHaveBeenCalledTimes(4);
});

it('returns the result of a confirmation that was pending when destroyed', async () => {
  const controller = await createCheckoutElements(options);
  const id = create.mock.calls[0][1];
  let finishConfirmation!: (result: CheckoutElements.Result) => void;
  (NativeStripeSdk.confirmCheckout as jest.Mock).mockReturnValueOnce(
    new Promise((resolve) => (finishConfirmation = resolve))
  );
  const confirmation = controller.confirm();

  await controller.destroy();
  expect(destroy).toHaveBeenCalledWith(id);
  const completed = { status: 'completed', paymentStatus: 'paid' } as const;
  finishConfirmation(completed);

  await expect(confirmation).resolves.toBe(completed);
});

it('bridges Express Checkout configuration without sending callbacks to native', async () => {
  const onResult = jest.fn();
  const configuration: CheckoutElements.ExpressCheckoutElementConfiguration = {
    googlePay: {
      display: 'automatic',
      label: 'Total',
      buttonType: 'checkout',
      additionalEnabledNetworks: ['INTERAC'],
    },
    link: { display: 'never' },
    appearance: {
      buttonTheme: 'dark',
      buttonLayout: { maxColumns: 2, maxRows: 1 },
      borderRadius: 12,
    },
    onResult,
  };
  create.mockResolvedValueOnce({ session: sessionWithWallet });
  const controller = await createCheckoutElements({
    ...options,
    expressCheckoutElement: configuration,
    paymentElement: {
      rowSelectionBehavior: {
        type: 'immediateAction',
        onSelectPaymentOption: jest.fn(),
      },
    },
  });
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { onResult: _callback, ...nativeConfiguration } = configuration;
  expect(create.mock.calls[0][0].expressCheckoutElement).toEqual(
    nativeConfiguration
  );
  expect(create.mock.calls[0][0].paymentElement.rowSelectionBehavior).toEqual({
    type: 'immediateAction',
  });
  expect(configuration.onResult).toBe(onResult);
  expect(controller.expressCheckoutElement).not.toBeNull();
  expect(controller.expressCheckoutElement).toBe(
    controller.expressCheckoutElement
  );
  await controller.destroy();
});

it('bridges Payment Element Google Pay display configuration', async () => {
  const controller = await createCheckoutElements({
    ...options,
    paymentElement: {
      googlePay: { display: 'never' },
    },
  });

  expect(create.mock.calls[0][0].paymentElement.googlePay).toEqual({
    display: 'never',
  });
  await controller.destroy();
});

it('subscribes to Express Checkout results before create, isolates controllers, and stops after destroy', async () => {
  const onResult = jest.fn();
  const otherResult = jest.fn();
  const canceled = { status: 'canceled' } as const;
  create.mockImplementationOnce(async (configuration, controllerId) => {
    expect(configuration.expressCheckoutElement).toEqual({
      applePay: { buttonType: 'checkout' },
    });
    emit('checkoutExpressCheckoutDidComplete', {
      controllerId,
      result: canceled,
    });
    return { session: sessionWithWallet };
  });
  const first = await createCheckoutElements({
    ...options,
    expressCheckoutElement: {
      applePay: { buttonType: 'checkout' },
      onResult,
    },
  });
  const second = await createCheckoutElements({
    ...options,
    expressCheckoutElement: { onResult: otherResult },
  });
  expect(first.expressCheckoutElement).not.toBeNull();
  expect(onResult).toHaveBeenCalledWith(canceled);
  const controllerId = create.mock.calls[0][1];
  const completed = { status: 'completed', paymentStatus: 'paid' } as const;
  emit('checkoutExpressCheckoutDidComplete', {
    controllerId,
    result: completed,
  });
  expect(onResult).toHaveBeenLastCalledWith(completed);
  expect(otherResult).not.toHaveBeenCalled();
  await first.destroy();
  emit('checkoutExpressCheckoutDidComplete', {
    controllerId,
    result: canceled,
  });
  expect(onResult).toHaveBeenCalledTimes(2);
  await second.destroy();
  expect(listeners.get('checkoutExpressCheckoutDidComplete')?.size).toBe(0);
});

it('does not expose an Express Checkout Element while no wallet is available', async () => {
  create.mockResolvedValueOnce({ session });
  const controller = await createCheckoutElements({
    ...options,
    expressCheckoutElement: { onResult: jest.fn() },
  });
  expect(controller.expressCheckoutElement).toBeNull();
  await controller.destroy();
});

it('keeps the configured Express handle when options are reused during creation', async () => {
  const config: CheckoutElements.CreateOptions = {
    ...options,
    expressCheckoutElement: { onResult: jest.fn() },
  };
  create.mockResolvedValueOnce({ session: sessionWithWallet });
  const first = createCheckoutElements(config);

  // Reuse the same options for another checkout before the first load returns.
  config.clientSecret = 'cs_test_another_secret_123';
  delete config.expressCheckoutElement;
  const second = createCheckoutElements(config);
  const [withExpress, withoutExpress] = await Promise.all([first, second]);
  try {
    expect(create.mock.calls[0][0].expressCheckoutElement).toEqual({});
    expect(withoutExpress.expressCheckoutElement).toBeNull();
    expect(
      withExpress.session.availableExpressCheckoutPaymentMethods.link.available
    ).toBe(true);
    expect(withExpress.expressCheckoutElement).not.toBeNull();
  } finally {
    await Promise.all([withExpress.destroy(), withoutExpress.destroy()]);
  }
});

it('follows wallet availability in the live session', async () => {
  create.mockResolvedValueOnce({ session });
  const controller = await createCheckoutElements({
    ...options,
    expressCheckoutElement: { onResult: jest.fn() },
  });
  const controllerId = create.mock.calls[0][1];
  const update = (next: typeof session) =>
    emit('checkoutControllerDidUpdate', {
      controllerId,
      status: 'ready',
      session: next,
    });
  expect(controller.expressCheckoutElement).toBeNull();

  update(sessionWithWallet);
  const element = controller.expressCheckoutElement;
  expect(element).not.toBeNull();
  expect(getCheckoutExpressCheckoutElementId(element!)).toBe(controllerId);

  update({ ...sessionWithWallet, email: 'updated@example.com' });
  expect(controller.expressCheckoutElement).toBe(element);

  update(session);
  expect(controller.expressCheckoutElement).toBeNull();

  update(sessionWithWallet);
  expect(controller.expressCheckoutElement).toBe(element);
  await controller.destroy();
});

it('does not expose an Express Checkout Element that was not configured', async () => {
  create.mockResolvedValueOnce({ session: sessionWithWallet });
  const controller = await createCheckoutElements(options);
  expect(controller.expressCheckoutElement).toBeNull();
  await controller.destroy();
});

it('keeps explicit confirmation outcomes separate from the Express Checkout callback', async () => {
  const onResult = jest.fn();
  create.mockResolvedValueOnce({ session: sessionWithWallet });
  const controller = await createCheckoutElements({
    ...options,
    expressCheckoutElement: { onResult },
  });
  const confirm = NativeStripeSdk.confirmCheckout as jest.Mock;
  const results: CheckoutElements.Result[] = [
    { status: 'completed', paymentStatus: 'paid' },
    { status: 'canceled' },
    { status: 'failed', error: { code: 'Failed', message: 'Declined' } },
  ];
  for (const result of results) {
    confirm.mockResolvedValueOnce(result);
    await expect(controller.confirm()).resolves.toBe(result);
    expect(onResult).not.toHaveBeenCalled();
  }
  confirm.mockRejectedValueOnce(new Error('Confirmation already active'));
  await expect(controller.confirm()).rejects.toThrow(
    'Confirmation already active'
  );
  expect(onResult).not.toHaveBeenCalled();

  emit('checkoutExpressCheckoutDidComplete', {
    controllerId: create.mock.calls[0][1],
    result: results[1],
  });
  expect(onResult).toHaveBeenCalledTimes(1);
  expect(onResult).toHaveBeenCalledWith(results[1]);
  await controller.destroy();
});

it('routes all inline payment outcomes to their controller and removes listeners on destruction', async () => {
  const firstResult = jest.fn();
  const secondResult = jest.fn();
  const first = await createCheckoutElements({
    ...options,
    expressCheckoutElement: { onResult: firstResult },
  });
  const second = await createCheckoutElements({
    ...options,
    expressCheckoutElement: { onResult: secondResult },
  });
  const firstId = create.mock.calls[0][1];
  const results: CheckoutElements.Result[] = [
    { status: 'completed', paymentStatus: 'paid' },
    { status: 'canceled' },
    { status: 'failed', error: { code: 'Failed', message: 'Declined' } },
  ];
  for (const result of results) {
    emit('checkoutExpressCheckoutDidComplete', {
      controllerId: firstId,
      result,
    });
    expect(firstResult).toHaveBeenLastCalledWith(result);
  }
  expect(firstResult).toHaveBeenCalledTimes(3);
  expect(secondResult).not.toHaveBeenCalled();
  await first.destroy();
  emit('checkoutExpressCheckoutDidComplete', {
    controllerId: firstId,
    result: results[0],
  });
  expect(firstResult).toHaveBeenCalledTimes(3);
  emit('checkoutExpressCheckoutDidComplete', {
    controllerId: create.mock.calls[1][1],
    result: results[1],
  });
  expect(secondResult).toHaveBeenCalledWith(results[1]);
  await second.destroy();
  expect(
    [...listeners.values()].every((callbacks) => callbacks.size === 0)
  ).toBe(true);
});

it('removes Express Checkout listeners when creation fails', async () => {
  create.mockRejectedValueOnce(new Error('Invalid session'));
  await expect(
    createCheckoutElements({
      ...options,
      expressCheckoutElement: { onResult: jest.fn() },
    })
  ).rejects.toThrow('Invalid session');
  expect(
    [...listeners.values()].every((callbacks) => callbacks.size === 0)
  ).toBe(true);
});
