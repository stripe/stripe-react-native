import {
  CheckoutCurrencySelectorElementView,
  CheckoutExpressCheckoutElementView,
  CheckoutPaymentElementView,
  ExpressCheckoutElementView,
  clearCheckoutLocalCustomerData,
  createCheckoutElements,
  useCheckoutElements,
} from '../../index';
import type { CheckoutElements } from '../../index';
import NativeStripePayments from '../../nativeStripePayments';
import { checkoutSession as session } from '../__fixtures__/session';

jest.mock('../../events', () => ({
  addPaymentsListener: jest.fn(() => ({ remove: jest.fn() })),
  isPaymentsPackageSheetId: (sheetId?: string | null) =>
    typeof sheetId === 'string' && sheetId.startsWith('payment-sheet-'),
  LEGACY_PAYMENT_SHEET_ID: 'legacy-root-payment-sheet',
}));
jest.mock('../../specs/NativeStripeSdkModule', () => ({
  __esModule: true,
  default: {
    getConstants: jest.fn(() => ({})),
  },
}));
jest.mock('../../nativeStripePayments', () => ({
  __esModule: true,
  default: {
    createCheckout: jest.fn(),
    destroyCheckout: jest.fn(),
    clearCheckoutLocalCustomerData: jest.fn(),
  },
}));

it('creates a Checkout controller through the package entry point', async () => {
  const options: CheckoutElements.CreateOptions = {
    clientSecret: 'cs_test_secret',
    returnURL: 'example://checkout',
  };
  jest.mocked(NativeStripePayments.createCheckout).mockResolvedValue({
    session,
    isCurrencySelectorAvailable: false,
  });

  const controller: CheckoutElements = await createCheckoutElements(options);

  expect(NativeStripePayments.createCheckout).toHaveBeenCalledWith(
    options,
    expect.any(String),
    null,
    true
  );
  expect(controller.session).toBe(session);
  await controller.destroy();
});

it('exports the Checkout hook, element views, and Express Checkout alias', () => {
  expect(typeof useCheckoutElements).toBe('function');
  expect(typeof CheckoutPaymentElementView).toBe('function');
  expect(typeof CheckoutCurrencySelectorElementView).toBe('function');
  expect(typeof ExpressCheckoutElementView).toBe('function');
  expect(CheckoutExpressCheckoutElementView).toBe(ExpressCheckoutElementView);
});

it('clears Checkout customer data through the package entry point', async () => {
  await clearCheckoutLocalCustomerData();

  expect(
    NativeStripePayments.clearCheckoutLocalCustomerData
  ).toHaveBeenCalledTimes(1);
});
