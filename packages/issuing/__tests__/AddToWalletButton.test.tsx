import React from 'react';
import { render } from '@testing-library/react-native';
import { createStripeClient } from '@stripe/react-native-core';
import { AddToWalletController } from '../src/createAddToWallet';
import { AddToWalletButton } from '../src/AddToWalletButton';
import type { UseAddToWalletResult } from '../src/useAddToWallet';

jest.mock('../src/nativeButton', () => {
  const ReactActual = require('react');
  const { View: NativeView } = jest.requireActual('react-native');
  return {
    NativeAddToWalletButton: (props: Record<string, unknown>) =>
      ReactActual.createElement(NativeView, {
        ...props,
        testID: 'issuing-wallet-button',
      }),
  };
});

const card = {
  primaryAccountIdentifier: 'V-123',
  name: 'Ada Lovelace',
  description: 'Company card',
  lastFour: '4242',
  brand: 'Visa',
};

function ready(
  overrides: Partial<UseAddToWalletResult> = {}
): UseAddToWalletResult {
  return {
    status: 'ready',
    error: null,
    details: { token: { id: 'tok_yellow', network: 4, serviceProvider: 4 } },
    reload: async () => undefined,
    client: createStripeClient({ publishableKey: 'pk_test_issuing' }),
    ephemeralKey: { secret: 'ek_test' },
    cardDetails: card,
    testEnv: true,
    isBounceProvisioned: false,
    ...overrides,
  };
}

describe('AddToWalletButton', () => {
  it('renders nothing until the controller is ready', () => {
    const onComplete = jest.fn();
    const hidden = render(
      <AddToWalletButton
        addToWallet={ready({ status: 'ineligible' })}
        onComplete={onComplete}
      />
    );
    expect(hidden.queryByTestId('issuing-wallet-button')).toBeNull();

    const visible = render(
      <AddToWalletButton addToWallet={ready()} onComplete={onComplete} />
    );
    const button = visible.getByTestId('issuing-wallet-button');
    expect(button.props.iosTheme).toBe('light');
    expect(button.props.androidDisplayMode).toBe('primary');
    expect(button.props.testEnv).toBe(true);
    expect(button.props.isBounceProvisioned).toBe(false);
    expect(button.props.client).toEqual({ publishableKey: 'pk_test_issuing' });
    expect(button.props.cardDetails).toEqual(card);
    expect(button.props.ephemeralKey).toEqual({ secret: 'ek_test' });
    expect(button.props.token).toEqual({
      id: 'tok_yellow',
      network: 4,
      serviceProvider: 4,
    });
    expect(button.props.androidAssetSource).toBeUndefined();
    expect(button.props.iOSButtonStyle).toBeUndefined();

    const defaults = render(
      <AddToWalletButton
        addToWallet={ready({
          testEnv: undefined,
          isBounceProvisioned: undefined,
          details: undefined,
        })}
        onComplete={onComplete}
      />
    );
    const fallback = defaults.getByTestId('issuing-wallet-button');
    expect(fallback.props.testEnv).toBe(false);
    expect(fallback.props.isBounceProvisioned).toBe(false);
    expect(fallback.props.token).toBeNull();
  });

  it('sends a controller client that is not the process client to native', () => {
    const connected = createStripeClient({
      publishableKey: 'pk_test_connected',
      stripeAccountId: 'acct_issuing',
    });
    const controller = new AddToWalletController(
      connected,
      'ready',
      { ephemeralKey: { secret: 'ek_test' }, cardDetails: card },
      card
    );
    const view = render(
      <AddToWalletButton addToWallet={controller} onComplete={jest.fn()} />
    );
    expect(view.getByTestId('issuing-wallet-button').props.client).toEqual({
      publishableKey: 'pk_test_connected',
      stripeAccountId: 'acct_issuing',
    });
  });

  it('renders nothing for a ready hook result without a client', () => {
    const view = render(
      <AddToWalletButton
        addToWallet={ready({ client: undefined })}
        onComplete={jest.fn()}
      />
    );
    expect(view.toJSON()).toBeNull();
  });

  it.each(['idle', 'loading', 'error', 'destroyed'] as const)(
    'renders nothing while the controller is %s',
    (status) => {
      const view = render(
        <AddToWalletButton
          addToWallet={
            { ...ready(), status } as unknown as UseAddToWalletResult
          }
          onComplete={jest.fn()}
        />
      );
      expect(view.queryByTestId('issuing-wallet-button')).toBeNull();
      expect(view.toJSON()).toBeNull();
    }
  );

  it('passes iosTheme and androidDisplayMode and maps the native result', () => {
    const onComplete = jest.fn();
    const view = render(
      <AddToWalletButton
        addToWallet={ready()}
        iosTheme="dark"
        androidDisplayMode="condensed"
        onComplete={onComplete}
      />
    );
    const button = view.getByTestId('issuing-wallet-button');
    expect(button.props.iosTheme).toBe('dark');
    expect(button.props.androidDisplayMode).toBe('condensed');

    button.props.onCompleteAction({ nativeEvent: { status: 'completed' } });
    button.props.onCompleteAction({ nativeEvent: { status: 'canceled' } });
    button.props.onCompleteAction({
      nativeEvent: {
        status: 'failed',
        error: { code: 'Failed', message: 'Issuer rejected the card.' },
      },
    });
    button.props.onCompleteAction({ nativeEvent: { status: 'failed' } });

    expect(onComplete).toHaveBeenNthCalledWith(1, { status: 'completed' });
    expect(onComplete).toHaveBeenNthCalledWith(2, { status: 'canceled' });
    expect(onComplete.mock.calls[2][0].error.message).toBe(
      'Issuer rejected the card.'
    );
    expect(onComplete.mock.calls[3][0].status).toBe('failed');
    expect(onComplete.mock.calls[3][0].error.message).toBe(
      'The operation failed for an unknown reason'
    );
  });

  it('keeps the native completion handler while onComplete is unchanged', () => {
    const onComplete = jest.fn();
    const view = render(
      <AddToWalletButton addToWallet={ready()} onComplete={onComplete} />
    );
    const first = view.getByTestId('issuing-wallet-button').props
      .onCompleteAction;
    view.rerender(
      <AddToWalletButton
        addToWallet={ready()}
        iosTheme="dark"
        onComplete={onComplete}
      />
    );
    const second = view.getByTestId('issuing-wallet-button').props
      .onCompleteAction;
    expect(second).toBe(first);
    expect(view.getByTestId('issuing-wallet-button').props.iosTheme).toBe(
      'dark'
    );
    expect(
      view.getByTestId('issuing-wallet-button').props.androidDisplayMode
    ).toBe('primary');
    expect(
      view.getByTestId('issuing-wallet-button').props.androidAssetSource
    ).toBeUndefined();
    expect(
      view.getByTestId('issuing-wallet-button').props.iOSButtonStyle
    ).toBeUndefined();

    view.rerender(
      <AddToWalletButton addToWallet={ready()} onComplete={jest.fn()} />
    );
    expect(
      view.getByTestId('issuing-wallet-button').props.onCompleteAction
    ).not.toBe(first);
  });
});
