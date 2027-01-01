import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import {
  CanceledError,
  StripeError,
  createStripeClient,
  useStripeClient,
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

function viewNode(view: ReturnType<typeof render>) {
  return view.UNSAFE_getByType('AddressSheetView' as never);
}

describe('AddressSheet', () => {
  beforeEach(() => {
    contextClient.mockReturnValue(null);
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
    expect(error).toBeInstanceOf(StripeError);
    expect(error.code).toBe('Canceled');
    expect(error.message).toBe('The flow has been canceled.');
  });

  it('maps a failed native error to a StripeError', () => {
    const onError = jest.fn();
    const view = render(
      <AddressSheet visible onSubmit={() => undefined} onError={onError} />
    );
    fireEvent(viewNode(view) as never, 'errorAction', {
      nativeEvent: {
        error: {
          code: 'Failed',
          message: 'The sheet could not be opened.',
        },
      },
    });
    expect(onError).toHaveBeenCalledTimes(1);
    const error = onError.mock.calls[0][0];
    expect(error).toBeInstanceOf(StripeError);
    expect(error.code).toBe('Failed');
    expect(error.message).toBe('The sheet could not be opened.');
  });

  it('sends the passed client to native', () => {
    const client = createStripeClient({
      publishableKey: 'pk_test_address',
      stripeAccountId: 'acct_address',
    });
    const view = render(
      <AddressSheet
        client={client}
        visible
        sheetTitle="Shipping"
        onSubmit={() => undefined}
        onError={() => undefined}
      />
    );
    const props = viewNode(view).props;
    expect(props.sheetTitle).toBe('Shipping');
    expect(props.client).toEqual({
      publishableKey: 'pk_test_address',
      stripeAccountId: 'acct_address',
    });
  });

  it('does not send a client when none is passed and none is in context', () => {
    const view = render(
      <AddressSheet
        visible
        onSubmit={() => undefined}
        onError={() => undefined}
      />
    );
    expect(viewNode(view).props.client).toBeUndefined();
  });

  it('sends the provider client when none is passed', () => {
    const client = createStripeClient({
      publishableKey: 'pk_test_address_provider',
      stripeAccountId: 'acct_address_provider',
    });
    contextClient.mockReturnValue(client);
    const view = render(
      <AddressSheet
        visible
        onSubmit={() => undefined}
        onError={() => undefined}
      />
    );
    expect(viewNode(view).props.client).toEqual({
      publishableKey: 'pk_test_address_provider',
      stripeAccountId: 'acct_address_provider',
    });
  });
});
