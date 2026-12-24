//
//  checkoutRedirect.test.tsx
//  stripe-react-native
//
//  Created by George Birch on 12/24/26.
//

import React from 'react';
import { Linking } from 'react-native';
import { act, render } from '@testing-library/react-native';
import { CommonActions, StackRouter } from '@react-navigation/routers';
import HomeScreen from '../../HomeScreen';
import {
  checkoutConfiguration,
  defaultPlaygroundSettings,
} from '../playgroundConfig';

const mockHandleURL = jest.fn();
const mockNavigation = { navigate: jest.fn() };
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => mockNavigation,
}));
jest.mock(
  '@stripe/stripe-react-native',
  () => ({
    useStripe: () => ({ handleURLCallback: mockHandleURL }),
    useOnramp: () => ({ configure: jest.fn() }),
  }),
  { virtual: true }
);

afterEach(() => jest.restoreAllMocks());

it.each([false, true])(
  'keeps Checkout in front during a redirect (handled: %s)',
  async (handled) => {
    const router = StackRouter({ initialRouteName: 'HomeScreen' });
    const config = {
      routeNames: [
        'HomeScreen',
        'CheckoutPlaygroundScreen',
        'CheckoutCartScreen',
        'PaymentResultScreen',
      ],
      routeParamList: {},
      routeGetIdList: {},
    };
    let state = router.getInitialState(config);
    mockNavigation.navigate.mockImplementation((name, params) => {
      state =
        router.getStateForAction(
          state,
          CommonActions.navigate(name, params),
          config
        ) ?? state;
    });
    jest.spyOn(Linking, 'getInitialURL').mockResolvedValue(null);
    const subscribe = jest.spyOn(Linking, 'addEventListener');
    const home = render(<HomeScreen />);
    mockNavigation.navigate('CheckoutPlaygroundScreen');
    mockNavigation.navigate('CheckoutCartScreen');
    const cart = state.routes[state.index];
    const url = checkoutConfiguration({
      clientSecret: 'cs_test_secret',
      settings: defaultPlaygroundSettings,
    }).returnURL;

    // iOS reports a handled Safari return before the separate confirm() result.
    const callback = subscribe.mock.calls.find(([name]) => name === 'url')?.[1];
    if (!callback) throw new Error('Home did not register its URL handler');
    mockHandleURL.mockResolvedValueOnce(handled);
    await act(async () => callback({ url }));
    expect(mockHandleURL).toHaveBeenCalledWith(url);
    const pending = state.routes[state.index].name;
    // The cart's success alert calls navigation.goBack() once.
    state =
      router.getStateForAction(
        state,
        { ...CommonActions.goBack(), source: cart.key },
        config
      ) ?? state;
    home.unmount();
    expect([pending, state.routes[state.index].name]).toEqual([
      'CheckoutCartScreen',
      'CheckoutPlaygroundScreen',
    ]);
  }
);
