const mockInjectJavaScript = jest.fn();
let webViewProps: {
  onMessage: (event: { nativeEvent: { data: string } }) => Promise<void>;
};

jest.mock('react-native-webview', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    WebView: React.forwardRef(
      (
        props: { onMessage: typeof webViewProps.onMessage },
        ref: React.Ref<unknown>
      ) => {
        webViewProps = props;
        React.useImperativeHandle(ref, () => ({
          injectJavaScript: mockInjectJavaScript,
        }));
        return React.createElement(View, { testID: 'connect-webview' });
      }
    ),
  };
});

const mockMissingState = {
  shape: 'throw' as 'throw' | 'undefined',
};

jest.mock(
  '@stripe/react-native-financial-connections',
  () => {
    if (mockMissingState.shape === 'throw') {
      throw new Error(
        'Cannot find module @stripe/react-native-financial-connections'
      );
    }
    return undefined;
  },
  { virtual: true }
);

import React from 'react';
import { act, render } from '@testing-library/react-native';
import vm from 'vm';
import { type StripeClient } from '@stripe/react-native-core';
import { StripeConnectProvider } from '../src';
import { EmbeddedComponent } from '../src/EmbeddedComponent';

function readReply(script: string) {
  const callSetterWithSerializableValue = jest.fn();
  vm.runInNewContext(script, {
    window: {
      location: {
        origin: 'https://connect-js.stripe.com',
        pathname: '/v1.0/react_native_webview.html',
      },
      callSetterWithSerializableValue,
    },
  });
  return callSetterWithSerializableValue.mock.calls[0][0].value as {
    error: { code: string; message: string } | null;
  };
}

async function send(message: unknown) {
  await act(async () => {
    await webViewProps.onMessage({
      nativeEvent: { data: JSON.stringify(message) },
    });
  });
}

describe('missing Financial Connections package', () => {
  beforeEach(() => {
    mockInjectJavaScript.mockClear();
  });

  it('posts an install error when requiring the package throws', async () => {
    mockMissingState.shape = 'throw';
    render(
      <StripeConnectProvider
        client={{ publishableKey: 'pk_test_123' } as StripeClient}
        getClientSecret={async () => 'acct_secret'}
      >
        <EmbeddedComponent component="account-onboarding" componentProps={{}} />
      </StripeConnectProvider>
    );
    await send({ type: 'pageDidLoad' });
    expect(mockInjectJavaScript).not.toHaveBeenCalled();
    await send({
      type: 'openFinancialConnections',
      data: { id: 'req_throw', clientSecret: 'cs_secret' },
    });
    const calls = mockInjectJavaScript.mock.calls;
    const script = calls[calls.length - 1]?.[0] as string;
    expect(readReply(script).error).toEqual({
      code: 'FinancialConnectionsUnavailable',
      message:
        'Install @stripe/react-native-financial-connections to link a bank account.',
    });
  });
});
