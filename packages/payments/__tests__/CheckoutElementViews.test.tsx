import React from 'react';
import { LayoutAnimation, Platform, TurboModuleRegistry } from 'react-native';
import { fireEvent, render } from '@testing-library/react-native';
import { createStripeClient } from '@stripe/react-native-core';
import {
  CheckoutCurrencySelectorElementView,
  CheckoutPaymentElementView,
  createCheckout,
} from '../checkout';
import type { CheckoutSession } from '../src/checkout';

const getEnforcing = TurboModuleRegistry.getEnforcing.bind(TurboModuleRegistry);

const session = {
  id: 'cs_test',
  availableExpressCheckoutPaymentMethods: {
    applePay: { available: false, type: 'apple_pay' },
    googlePay: { available: false, type: 'google_pay' },
    link: { available: false, type: 'link' },
  },
  livemode: false,
  orderSummaryItems: [],
  discountAmounts: [],
  totals: {
    subtotal: { amount: '$0.00', minorUnitsAmount: 0 },
    taxExclusive: { amount: '$0.00', minorUnitsAmount: 0 },
    taxInclusive: { amount: '$0.00', minorUnitsAmount: 0 },
    discount: { amount: '$0.00', minorUnitsAmount: 0 },
    total: { amount: '$0.00', minorUnitsAmount: 0 },
  },
  status: { type: 'open' },
} as CheckoutSession;

const native = {
  createCheckout: jest.fn(),
  destroyCheckout: jest.fn(async () => undefined),
  addListener: jest.fn(),
  removeListeners: jest.fn(),
};

beforeEach(() => {
  native.createCheckout.mockReset();
  native.createCheckout.mockResolvedValue({
    session,
    isCurrencySelectorAvailable: true,
  });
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
  jest.restoreAllMocks();
});

async function checkout() {
  return createCheckout(createStripeClient({ publishableKey: 'pk_view' }), {
    clientSecret: 'cs_test_secret',
    returnURL: 'example://checkout',
    paymentElement: {},
    currencySelectorElement: {},
  });
}

describe('checkout element views', () => {
  it.each(['ios', 'android'] as const)(
    'passes the controller id and native height to the payment element on %s',
    async (os) => {
      Platform.OS = os;
      const configureNext = jest
        .spyOn(LayoutAnimation, 'configureNext')
        .mockImplementation(() => undefined);
      const first = await checkout();
      const second = await checkout();
      const view = render(
        <CheckoutPaymentElementView element={first.paymentElement} />
      );
      const node = () =>
        view.UNSAFE_getByType('CheckoutPaymentElementView' as never);
      expect(node().props.controllerId).toBe(
        native.createCheckout.mock.calls[0][1]
      );
      expect(node().props.style).toEqual([{ width: '100%' }, { height: 1 }]);
      const style = node().props.style;
      const onHeightChanged = node().props.onHeightChanged;
      view.rerender(
        <CheckoutPaymentElementView element={first.paymentElement} />
      );
      expect(node().props.style).toBe(style);
      expect(node().props.onHeightChanged).toBe(onHeightChanged);
      fireEvent(node(), 'heightChanged', { nativeEvent: { height: 140 } });
      expect(configureNext).toHaveBeenCalledTimes(1);
      expect(configureNext).toHaveBeenCalledWith(
        LayoutAnimation.Presets.easeInEaseOut
      );
      expect(node().props.style).toEqual([{ width: '100%' }, { height: 140 }]);
      expect(node().props.style).not.toBe(style);
      expect(node().props.onHeightChanged).toBe(onHeightChanged);
      fireEvent(node(), 'heightChanged', { nativeEvent: { height: 140 } });
      expect(configureNext).toHaveBeenCalledTimes(1);
      expect(node().props.style).toEqual([{ width: '100%' }, { height: 140 }]);
      fireEvent(node(), 'heightChanged', { nativeEvent: { height: 0 } });
      expect(configureNext).toHaveBeenCalledTimes(2);
      expect(node().props.style).toEqual([{ width: '100%' }, { height: 0 }]);
      fireEvent(node(), 'heightChanged', {
        nativeEvent: { height: 'tall' },
      });
      expect(configureNext).toHaveBeenCalledTimes(2);
      expect(node().props.style).toEqual([{ width: '100%' }, { height: 0 }]);
      view.rerender(
        <CheckoutPaymentElementView element={second.paymentElement} />
      );
      expect(node().props.controllerId).toBe(
        native.createCheckout.mock.calls[1][1]
      );
      expect(node().props.style).toEqual([{ width: '100%' }, { height: 1 }]);
      view.unmount();
      await first.destroy();
      await second.destroy();
    }
  );

  it.each(['ios', 'android'] as const)(
    'passes the currency selector height on %s',
    async (os) => {
      Platform.OS = os;
      const controller = await checkout();
      const selector = controller.currencySelectorElement;
      if (selector == null) {
        throw new Error('expected a currency selector');
      }
      const view = render(
        <CheckoutCurrencySelectorElementView element={selector} />
      );
      const node = () =>
        view.UNSAFE_getByType('CheckoutCurrencySelectorElementView' as never);
      expect(node().props.controllerId).toBe(
        native.createCheckout.mock.calls[0][1]
      );
      expect(node().props.style).toEqual({ height: 1 });
      const style = node().props.style;
      const onHeightChanged = node().props.onHeightChanged;
      view.rerender(<CheckoutCurrencySelectorElementView element={selector} />);
      expect(node().props.style).toBe(style);
      expect(node().props.onHeightChanged).toBe(onHeightChanged);
      fireEvent(node(), 'heightChanged', { nativeEvent: { height: 36 } });
      expect(node().props.style).toEqual({ height: 36 });
      expect(node().props.style).not.toBe(style);
      expect(node().props.onHeightChanged).toBe(onHeightChanged);
      fireEvent(node(), 'heightChanged', { nativeEvent: { height: 36 } });
      expect(node().props.style).toEqual({ height: 36 });
      fireEvent(node(), 'heightChanged', {
        nativeEvent: { height: 'tall' },
      });
      expect(node().props.style).toEqual({ height: 36 });
      view.unmount();
      await controller.destroy();
    }
  );

  it('rejects an element that Checkout did not create', async () => {
    expect(() =>
      render(
        <CheckoutPaymentElementView
          element={{ present: async () => undefined }}
        />
      )
    ).toThrow('Payment Element was not created by this SDK.');
    expect(() =>
      render(<CheckoutCurrencySelectorElementView element={{}} />)
    ).toThrow('Currency Selector Element was not created by this SDK.');
  });
});
