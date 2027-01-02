import { addPaymentsListener } from '../events';
import NativeStripePayments from '../nativeStripePayments';

jest.mock('../specs/NativeStripeSdkModule', () => ({
  __esModule: true,
  default: {
    addListener: jest.fn(),
    removeListeners: jest.fn(),
  },
}));
jest.mock('../nativeStripePayments', () => ({
  __esModule: true,
  default: {
    onConfirmHandlerCallback: jest.fn(),
  },
}));

const native = jest.mocked(NativeStripePayments);

it('runs the root handler when StripePayments fires a typed confirm event', () => {
  const handler = jest.fn();
  let typedHandler: ((event: unknown) => void) | undefined;
  native.onConfirmHandlerCallback.mockImplementation((listener) => {
    typedHandler = listener as (event: unknown) => void;
    return { remove: jest.fn() };
  });

  addPaymentsListener('onConfirmHandlerCallback', handler);

  expect(native.onConfirmHandlerCallback).toHaveBeenCalledTimes(1);
  typedHandler?.({
    paymentMethod: { id: 'pm_typed' },
    shouldSavePaymentMethod: false,
    sheetId: 'legacy-root-payment-sheet',
  });
  expect(handler).toHaveBeenCalledWith({
    paymentMethod: { id: 'pm_typed' },
    shouldSavePaymentMethod: false,
    sheetId: 'legacy-root-payment-sheet',
  });
});
