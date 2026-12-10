import React from 'react';
import * as ReactNative from 'react-native';
import { render, waitFor } from '@testing-library/react-native';
import {
  createStripeClient,
  resolveClientArgs,
  StripeClientProvider,
} from '@stripe/react-native-core';
import { AddToWalletButton } from '../AddToWalletButton';

jest.mock('../../specs/NativeAddToWalletButton', () => {
  const MockReact = require('react');
  const { View } = require('react-native');

  return function MockAddToWalletButton(props: Record<string, unknown>) {
    return MockReact.createElement(View, props);
  };
});

jest.mock(
  '@stripe/react-native-core/src/specs/NativeStripeCoreSdkModule',
  () => ({
    __esModule: true,
    default: {
      initialise: jest.fn(async () => undefined),
      configure: jest.fn(async () => undefined),
      createRadarSession: jest.fn(async () => ({ id: 'rse_atw' })),
    },
  })
);

const props = {
  androidAssetSource: { uri: 'https://example.com/wallet.png' },
  cardDetails: {
    primaryAccountIdentifier: 'V-123',
    name: 'Jenny Rosen',
    description: 'Test card',
  },
  ephemeralKey: { id: 'ephkey_atw', secret: 'ek_test_atw' },
  onComplete: jest.fn(),
} as const;

beforeEach(() => {
  jest.resetAllMocks();
});

it('passes null client outside StripeClientProvider', () => {
  const { UNSAFE_getByType } = render(<AddToWalletButton {...props} />);
  expect(UNSAFE_getByType(ReactNative.View).props.client).toBeNull();
});

it('forwards resolveClientArgs from StripeClientProvider as the native client prop', async () => {
  const client = createStripeClient({
    publishableKey: 'pk_test_atw_call',
    stripeAccountId: 'acct_atw',
  });
  const { UNSAFE_getByType } = render(
    <StripeClientProvider client={client}>
      <AddToWalletButton {...props} />
    </StripeClientProvider>
  );

  await waitFor(() => {
    expect(UNSAFE_getByType(ReactNative.View).props.client).toEqual({
      publishableKey: 'pk_test_atw_call',
      stripeAccountId: 'acct_atw',
    });
  });
});

it('renders the nested provider client when it differs from the process client', async () => {
  const root = createStripeClient({
    publishableKey: 'pk_test_atw_root',
  });
  const nested = createStripeClient({
    publishableKey: 'pk_test_atw_nested',
    stripeAccountId: 'acct_atw_nested',
  });
  const onComplete = jest.fn();
  const { UNSAFE_getByType } = render(
    <StripeClientProvider client={root}>
      <StripeClientProvider client={nested}>
        <AddToWalletButton {...props} onComplete={onComplete} />
      </StripeClientProvider>
    </StripeClientProvider>
  );

  await waitFor(() => {
    expect(UNSAFE_getByType(ReactNative.View).props.client).toEqual(
      resolveClientArgs(nested)
    );
  });
  expect(onComplete).not.toHaveBeenCalledWith(
    expect.objectContaining({
      error: expect.objectContaining({ stripeErrorCode: 'client_mismatch' }),
    })
  );
});
