import { addPaymentsListener } from '../events';
import NativeStripePayments from '../nativeStripePayments';
import { useEmbeddedPaymentElement } from '../types/EmbeddedPaymentElement';
import { renderHook, waitFor } from '@testing-library/react-native';

jest.mock('../events', () => ({
  addPaymentsListener: jest.fn(),
  isPaymentsPackageSheetId: (sheetId?: string | null) =>
    typeof sheetId === 'string' && sheetId.startsWith('payment-sheet-'),
  isPaymentsPackageEmbeddedId: (id?: string | null) =>
    typeof id === 'string' && id.startsWith('embedded-'),
  LEGACY_PAYMENT_SHEET_ID: 'legacy-root-payment-sheet',
}));
jest.mock('../nativeStripePayments', () => ({
  __esModule: true,
  default: {
    getConstants: jest.fn(() => ({})),
    createEmbeddedPaymentElement: jest.fn(),
  },
}));
jest.mock('@stripe/react-native-payments', () => ({
  NativeEmbeddedPaymentElement: {},
  NativeEmbeddedPaymentElementCommands: {},
}));

const native = jest.mocked(NativeStripePayments);

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(addPaymentsListener).mockImplementation(() => {
    return { remove: jest.fn() } as any;
  });
});

it('sets loadingError when createEmbeddedPaymentElement rejects', async () => {
  native.createEmbeddedPaymentElement.mockRejectedValue({
    message:
      'Only one Stripe sheet or Embedded Payment Element can be live at a time. Dismiss the open sheet or unmount the other EmbeddedPaymentElementView first.',
  });

  const { result } = renderHook(() =>
    useEmbeddedPaymentElement(
      { mode: { amount: 100, currencyCode: 'USD' } } as any,
      { merchantDisplayName: 'Test' }
    )
  );

  await waitFor(() =>
    expect(result.current.loadingError?.message).toBe(
      'Only one Stripe sheet or Embedded Payment Element can be live at a time. Dismiss the open sheet or unmount the other EmbeddedPaymentElementView first.'
    )
  );
  expect(result.current.embeddedPaymentElementView).toBeNull();
});
