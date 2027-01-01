import React from 'react';
import { LayoutAnimation } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';
import { createStripeClient } from '@stripe/react-native-core';
import { NativeEventEmitter, TurboModuleRegistry } from 'react-native';
import {
  CheckoutCurrencySelectorElementView,
  CheckoutExpressCheckoutElementView,
  CheckoutPaymentElementView,
  createCheckout,
} from '../src/checkout';
import type {
  CheckoutCurrencySelectorElement,
  CheckoutExpressCheckoutElement,
  CheckoutPaymentElement,
  CheckoutSession,
  CreateCheckoutOptions,
} from '../src/checkout';

jest.mock('../src/specs/NativeCheckoutPaymentElement', () => ({
  __esModule: true,
  default: require('react-native').View,
}));
jest.mock('../src/specs/NativeCheckoutCurrencySelectorElement', () => ({
  __esModule: true,
  default: require('react-native').View,
}));
jest.mock('../src/specs/NativeCheckoutExpressCheckoutElement', () => ({
  __esModule: true,
  default: require('react-native').View,
}));

const getEnforcing = TurboModuleRegistry.getEnforcing.bind(TurboModuleRegistry);

const native = {
  createCheckout: jest.fn(),
  destroyCheckout: jest.fn(),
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
  currencySelectorElement: {},
};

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
  native.createCheckout.mockReset().mockResolvedValue({
    session,
    isCurrencySelectorAvailable: true,
  });
  native.destroyCheckout.mockReset().mockResolvedValue(undefined);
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

it('renders nothing after the controller is destroyed', async () => {
  const checkout = await createCheckout(
    createStripeClient({ publishableKey: 'pk_test_checkout' }),
    options
  );
  const payment = render(
    <CheckoutPaymentElementView element={checkout.paymentElement!} />
  );
  const currency = render(
    <CheckoutCurrencySelectorElementView
      element={checkout.currencySelectorElement!}
    />
  );
  expect(
    payment.UNSAFE_queryByType(require('react-native').View)
  ).not.toBeNull();
  expect(
    currency.UNSAFE_queryByType(require('react-native').View)
  ).not.toBeNull();

  await act(async () => {
    await checkout.destroy();
  });
  expect(payment.UNSAFE_queryByType(require('react-native').View)).toBeNull();
  expect(currency.UNSAFE_queryByType(require('react-native').View)).toBeNull();
});

it('follows native height and reports it', async () => {
  const configureNext = jest
    .spyOn(LayoutAnimation, 'configureNext')
    .mockImplementation(() => {});
  const checkout = await createCheckout(
    createStripeClient({ publishableKey: 'pk_test_checkout' }),
    options
  );
  const onHeightChanged = jest.fn();
  const view = render(
    <CheckoutPaymentElementView
      element={checkout.paymentElement!}
      onHeightChanged={onHeightChanged}
    />
  );
  const nativeElement = view.UNSAFE_getByType(require('react-native').View);
  expect(nativeElement.props.controllerId).toBe(
    native.createCheckout.mock.calls[0][1]
  );
  act(() => {
    fireEvent(nativeElement, 'heightChanged', {
      nativeEvent: { height: 140 },
    });
  });
  expect(configureNext).toHaveBeenCalledWith(
    LayoutAnimation.Presets.easeInEaseOut
  );
  expect(onHeightChanged).toHaveBeenCalledWith(140);
  act(() => {
    fireEvent(nativeElement, 'heightChanged', {
      nativeEvent: { height: 140 },
    });
    fireEvent(nativeElement, 'heightChanged', {
      nativeEvent: {},
    });
  });
  expect(onHeightChanged).toHaveBeenCalledTimes(1);
  await act(async () => {
    await checkout.destroy();
  });
  configureNext.mockRestore();
});

it('renders nothing for an unbound Payment Element or Currency Selector', () => {
  const payment = render(
    <CheckoutPaymentElementView element={{} as CheckoutPaymentElement} />
  );
  const currency = render(
    <CheckoutCurrencySelectorElementView
      element={{} as CheckoutCurrencySelectorElement}
    />
  );
  const missingPayment = render(
    <CheckoutPaymentElementView
      element={null as unknown as CheckoutPaymentElement}
    />
  );
  const missingCurrency = render(
    <CheckoutCurrencySelectorElementView
      element={null as unknown as CheckoutCurrencySelectorElement}
    />
  );
  expect(payment.UNSAFE_queryByType(require('react-native').View)).toBeNull();
  expect(currency.UNSAFE_queryByType(require('react-native').View)).toBeNull();
  expect(
    missingPayment.UNSAFE_queryByType(require('react-native').View)
  ).toBeNull();
  expect(
    missingCurrency.UNSAFE_queryByType(require('react-native').View)
  ).toBeNull();
});

it('follows Currency Selector height and ignores a repeated height', async () => {
  const checkout = await createCheckout(
    createStripeClient({ publishableKey: 'pk_test_checkout' }),
    options
  );
  const onHeightChanged = jest.fn();
  const view = render(
    <CheckoutCurrencySelectorElementView
      element={checkout.currencySelectorElement!}
      onHeightChanged={onHeightChanged}
    />
  );
  const nativeElement = view.UNSAFE_getByType(require('react-native').View);
  expect(nativeElement.props.controllerId).toBe(
    native.createCheckout.mock.calls[0][1]
  );
  act(() => {
    fireEvent(nativeElement, 'heightChanged', {
      nativeEvent: { height: 88 },
    });
  });
  expect(onHeightChanged).toHaveBeenCalledWith(88);
  expect(nativeElement.props.style).toEqual(
    expect.arrayContaining([expect.objectContaining({ height: 88 })])
  );
  act(() => {
    fireEvent(nativeElement, 'heightChanged', {
      nativeEvent: { height: 88 },
    });
    fireEvent(nativeElement, 'heightChanged', {
      nativeEvent: { height: 'tall' },
    });
  });
  expect(onHeightChanged).toHaveBeenCalledTimes(1);
  await act(async () => {
    await checkout.destroy();
  });
});

it('renders the Express Checkout Element and follows native height', async () => {
  const walletSession: CheckoutSession = {
    ...session,
    availableExpressCheckoutPaymentMethods: {
      applePay: { available: true, type: 'apple_pay' },
      googlePay: { available: true, type: 'google_pay' },
      link: { available: false, type: 'link' },
    },
  };
  native.createCheckout.mockResolvedValueOnce({
    session: walletSession,
    isCurrencySelectorAvailable: true,
  });
  const checkout = await createCheckout(
    createStripeClient({ publishableKey: 'pk_test_checkout' }),
    {
      ...options,
      expressCheckoutElement: { onResult: jest.fn() },
    }
  );
  const onHeightChanged = jest.fn();
  const view = render(
    <CheckoutExpressCheckoutElementView
      element={checkout.expressCheckoutElement!}
      onHeightChanged={onHeightChanged}
    />
  );
  const nativeElement = view.UNSAFE_getByType(require('react-native').View);
  expect(nativeElement.props.controllerId).toBe(
    native.createCheckout.mock.calls[0][1]
  );
  act(() => {
    fireEvent(nativeElement, 'heightChanged', {
      nativeEvent: { height: 56 },
    });
  });
  expect(onHeightChanged).toHaveBeenCalledWith(56);
  expect(
    view.UNSAFE_getByType(require('react-native').View).props.style
  ).toEqual(expect.arrayContaining([expect.objectContaining({ height: 56 })]));
  act(() => {
    fireEvent(nativeElement, 'heightChanged', {
      nativeEvent: { height: 56 },
    });
    fireEvent(nativeElement, 'heightChanged', {
      nativeEvent: {},
    });
  });
  expect(onHeightChanged).toHaveBeenCalledTimes(1);
  await act(async () => {
    await checkout.destroy();
  });
  expect(view.UNSAFE_queryByType(require('react-native').View)).toBeNull();
});

it('renders nothing for an unbound Express Checkout Element', () => {
  const unbound = render(
    <CheckoutExpressCheckoutElementView
      element={{} as CheckoutExpressCheckoutElement}
    />
  );
  const missing = render(
    <CheckoutExpressCheckoutElementView
      element={null as unknown as CheckoutExpressCheckoutElement}
    />
  );
  expect(unbound.UNSAFE_queryByType(require('react-native').View)).toBeNull();
  expect(missing.UNSAFE_queryByType(require('react-native').View)).toBeNull();
});
