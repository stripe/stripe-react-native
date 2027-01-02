import { checkoutSession as session } from '../__fixtures__/session';
import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { CheckoutCurrencySelectorElementView } from '../../components/CheckoutCurrencySelectorElementView';
import { createCheckoutElements } from '../createCheckoutElements';
import type { CheckoutElements } from '../../types/CheckoutElements';
import NativeStripePayments from '../../nativeStripePayments';

jest.mock('../../events', () => ({
  addPaymentsListener: jest.fn(() => ({ remove: jest.fn() })),
  isPaymentsPackageSheetId: (sheetId?: string | null) =>
    typeof sheetId === 'string' && sheetId.startsWith('payment-sheet-'),
  LEGACY_PAYMENT_SHEET_ID: 'legacy-root-payment-sheet',
}));
jest.mock('@stripe/react-native-payments', () => ({
  NativeCheckoutCurrencySelectorElement: require('react-native').View,
}));
jest.mock('../../nativeStripePayments', () => ({
  __esModule: true,
  default: { createCheckout: jest.fn(), destroyCheckout: jest.fn() },
}));

it('exposes only available elements and follows their native height', async () => {
  const options: CheckoutElements.CreateOptions = {
    clientSecret: 'cs_test_secret',
    returnURL: 'example://checkout',
    currencySelectorElement: {},
  };
  (NativeStripePayments.createCheckout as jest.Mock)
    .mockResolvedValueOnce({ session, isCurrencySelectorAvailable: true })
    .mockResolvedValueOnce({ session, isCurrencySelectorAvailable: false });
  const available = await createCheckoutElements(options);
  const unavailable = await createCheckoutElements(options);
  expect(unavailable.currencySelectorElement).toBeNull();
  const { UNSAFE_getByType } = render(
    <CheckoutCurrencySelectorElementView
      element={available.currencySelectorElement!}
    />
  );
  const nativeElement = UNSAFE_getByType(require('react-native').View);
  expect(nativeElement.props.controllerId).toBe(
    (NativeStripePayments.createCheckout as jest.Mock).mock.calls[0][1]
  );
  fireEvent(nativeElement, 'heightChanged', {
    nativeEvent: { height: 72 },
  });
  expect(nativeElement.props.style).toEqual({ height: 72 });
  await Promise.all([available.destroy(), unavailable.destroy()]);
});
