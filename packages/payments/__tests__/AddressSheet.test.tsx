import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import {
  CanceledError,
  createStripeClient,
  resolveClientArgs,
  useStripeClient,
  type StripeClient,
} from '@stripe/react-native-core';
import { AddressSheet } from '../src';
import type { CollectAddressResult } from '../src';

jest.mock('@stripe/react-native-core', () => {
  const actual = jest.requireActual('@stripe/react-native-core');
  return {
    ...actual,
    useStripeClient: jest.fn(() => null),
  };
});

const contextClient = useStripeClient as jest.MockedFunction<
  typeof useStripeClient
>;

const collected: CollectAddressResult = {
  name: 'Jane Doe',
  phone: '555',
  isCheckboxSelected: false,
  address: {
    city: 'South San Francisco',
    country: 'US',
    line1: '354 Oyster Point Blvd',
    line2: '',
    postalCode: '94080',
    state: 'CA',
  },
};

function client(publishableKey: string): StripeClient {
  return createStripeClient({
    publishableKey,
    stripeAccountId: 'acct_sheet',
  });
}

function viewNode(view: ReturnType<typeof render>) {
  return view.UNSAFE_getByType('AddressSheetView' as never);
}

beforeEach(() => {
  contextClient.mockReset();
  contextClient.mockReturnValue(null);
});

describe('AddressSheet', () => {
  it('sends an explicit client and ignores the provider client', () => {
    const provider = client('pk_provider_sheet');
    const explicit = client('pk_explicit_sheet');
    contextClient.mockReturnValue(provider);
    const view = render(
      <AddressSheet
        visible
        client={explicit}
        onSubmit={() => undefined}
        onError={() => undefined}
      />
    );
    expect(viewNode(view).props.client).toEqual(resolveClientArgs(explicit));
    expect(viewNode(view).props.client).not.toEqual(
      resolveClientArgs(provider)
    );
  });

  it('sends null when the client prop is omitted and does not use the provider client', () => {
    const provider = client('pk_provider_only');
    contextClient.mockReturnValue(provider);
    const view = render(
      <AddressSheet
        visible
        onSubmit={() => undefined}
        onError={() => undefined}
      />
    );
    expect(viewNode(view).props.client).toBeNull();
  });

  it('sends null and does not throw when no client is available', () => {
    const view = render(
      <AddressSheet
        visible
        onSubmit={() => undefined}
        onError={() => undefined}
      />
    );
    expect(viewNode(view).props.client).toBeNull();
  });

  it('maps submit and error events, including cancel', () => {
    const onSubmit = jest.fn();
    const onError = jest.fn();
    const view = render(
      <AddressSheet visible onSubmit={onSubmit} onError={onError} />
    );
    fireEvent(viewNode(view) as never, 'submitAction', {
      nativeEvent: { result: collected },
    });
    expect(onSubmit).toHaveBeenCalledWith(collected);
    fireEvent(viewNode(view) as never, 'errorAction', {
      nativeEvent: {
        error: {
          code: 'Canceled',
          message: 'The flow has been canceled.',
        },
      },
    });
    expect(onError).toHaveBeenCalledTimes(1);
    const error = onError.mock.calls[0][0];
    expect(error).toBeInstanceOf(CanceledError);
    expect(error.code).toBe('Canceled');
    expect(error.message).toBe('The flow has been canceled.');
  });
});
