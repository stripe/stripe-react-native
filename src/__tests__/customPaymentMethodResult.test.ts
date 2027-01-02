import { addPaymentsListener } from '../events';
import { initPaymentSheet } from '../functions';
import NativeStripePayments from '../nativeStripePayments';
import { useEmbeddedPaymentElement } from '../types/EmbeddedPaymentElement';
import { CustomPaymentMethodResultStatus } from '../types/PaymentSheet';
import { renderHook, waitFor } from '@testing-library/react-native';

jest.mock('../events', () => ({
  addPaymentsListener: jest.fn(),
  isPaymentsPackageSheetId: (sheetId?: string | null) =>
    typeof sheetId === 'string' && sheetId.startsWith('payment-sheet-'),
  isPaymentsPackageEmbeddedId: (id?: string | null) =>
    typeof id === 'string' && id.startsWith('embedded-'),
  LEGACY_PAYMENT_SHEET_ID: 'legacy-root-payment-sheet',
}));
jest.mock('../specs/NativeStripeSdkModule', () => ({
  __esModule: true,
  default: { getConstants: jest.fn(() => ({})) },
}));
jest.mock('../nativeStripePayments', () => ({
  __esModule: true,
  default: {
    getConstants: jest.fn(() => ({})),
    initPaymentSheet: jest.fn(),
    customPaymentMethodResultCallback: jest.fn(),
    createEmbeddedPaymentElement: jest.fn(),
  },
}));
jest.mock('@stripe/react-native-payments', () => ({
  NativeEmbeddedPaymentElement: {},
  NativeEmbeddedPaymentElementCommands: {},
}));

const native = jest.mocked(NativeStripePayments);
const listeners = new Map<string, (event: any) => void>();

beforeEach(() => {
  jest.clearAllMocks();
  listeners.clear();
  native.initPaymentSheet.mockResolvedValue({});
  native.createEmbeddedPaymentElement.mockResolvedValue(undefined);
  native.customPaymentMethodResultCallback.mockResolvedValue(undefined);
  jest.mocked(addPaymentsListener).mockImplementation((event, handler) => {
    listeners.set(event, handler as (payload: any) => void);
    return { remove: jest.fn() } as any;
  });
});

it('sends the Payment Sheet request id back with the custom payment method result', async () => {
  const handler = jest.fn((_method, _billing, resultHandler) => {
    resultHandler({ status: CustomPaymentMethodResultStatus.Completed });
  });

  await initPaymentSheet({
    merchantDisplayName: 'Test',
    paymentIntentClientSecret: 'pi_test_secret',
    returnURL: 'stripe-example://stripe-redirect',
    customPaymentMethodConfiguration: {
      customPaymentMethods: [{ id: 'cpmt_test' }],
      confirmCustomPaymentMethodCallback: handler,
    },
  });

  listeners.get('onCustomPaymentMethodConfirmHandlerCallback')?.({
    customPaymentMethod: { id: 'cpmt_test' },
    billingDetails: null,
    requestId: 'req_sheet',
  });

  expect(handler).toHaveBeenCalledTimes(1);
  expect(native.customPaymentMethodResultCallback).toHaveBeenCalledWith({
    status: 'completed',
    requestId: 'req_sheet',
  });
});

it('sends the Embedded Payment Element request id back with the custom payment method result', async () => {
  const handler = jest.fn((_method, _billing, resultHandler) => {
    resultHandler({ status: CustomPaymentMethodResultStatus.Canceled });
  });

  renderHook(() =>
    useEmbeddedPaymentElement(
      {
        mode: { amount: 100, currencyCode: 'USD' },
        confirmHandler: jest.fn(),
      } as any,
      {
        merchantDisplayName: 'Test',
        customPaymentMethodConfiguration: {
          customPaymentMethods: [{ id: 'cpmt_embedded' }],
          confirmCustomPaymentMethodCallback: handler,
        },
      }
    )
  );

  await waitFor(() =>
    expect(native.createEmbeddedPaymentElement).toHaveBeenCalled()
  );

  listeners.get('onCustomPaymentMethodConfirmHandlerCallback')?.({
    customPaymentMethod: { id: 'cpmt_embedded' },
    billingDetails: null,
    requestId: 'req_embedded',
  });

  expect(handler).toHaveBeenCalledTimes(1);
  expect(native.customPaymentMethodResultCallback).toHaveBeenCalledWith({
    status: 'canceled',
    requestId: 'req_embedded',
  });
});
