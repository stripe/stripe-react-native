import { checkoutSession as session } from '../__fixtures__/session';
import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { LayoutAnimation } from 'react-native';
import { CheckoutPaymentElementView } from '../../components/CheckoutPaymentElementView';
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
  NativeCheckoutPaymentElement: require('react-native').View,
}));
jest.mock('../../nativeStripePayments', () => ({
  __esModule: true,
  default: { createCheckout: jest.fn(), destroyCheckout: jest.fn() },
}));

it('routes the controller ID and resets native height when the element changes', async () => {
  const configureNext = jest
    .spyOn(LayoutAnimation, 'configureNext')
    .mockImplementation(() => {});
  const options: CheckoutElements.CreateOptions = {
    clientSecret: 'cs_test_secret',
    returnURL: 'example://checkout',
    paymentElement: {},
  };
  (NativeStripePayments.createCheckout as jest.Mock)
    .mockResolvedValueOnce({ controllerId: 'controller-1', session })
    .mockResolvedValueOnce({ controllerId: 'controller-2', session });
  const first = await createCheckoutElements(options);
  const second = await createCheckoutElements(options);
  const { UNSAFE_getByType, rerender, unmount } = render(
    <CheckoutPaymentElementView element={first.paymentElement!} />
  );
  const nativeElement = () => UNSAFE_getByType(require('react-native').View);
  expect(nativeElement().props.controllerId).toBe(
    (NativeStripePayments.createCheckout as jest.Mock).mock.calls[0][1]
  );
  expect(nativeElement().props.style).toEqual({ width: '100%', height: 1 });
  fireEvent(nativeElement(), 'heightChanged', {
    nativeEvent: { height: 140 },
  });
  expect(configureNext).toHaveBeenCalledWith(
    LayoutAnimation.Presets.easeInEaseOut
  );
  expect(nativeElement().props.style).toEqual({ width: '100%', height: 140 });
  rerender(<CheckoutPaymentElementView element={second.paymentElement!} />);
  expect(nativeElement().props.controllerId).toBe(
    (NativeStripePayments.createCheckout as jest.Mock).mock.calls[1][1]
  );
  expect(nativeElement().props.style).toEqual({ width: '100%', height: 1 });
  unmount();
  await Promise.all([first.destroy(), second.destroy()]);
  configureNext.mockRestore();
});
