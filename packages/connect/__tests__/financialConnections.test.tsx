const mockInjectJavaScript = jest.fn();
let webViewProps: {
  onMessage: (event: { nativeEvent: { data: string } }) => Promise<void>;
  injectedJavaScriptBeforeContentLoaded: string;
};

jest.mock('react-native-webview', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    WebView: React.forwardRef(
      (props: typeof webViewProps, ref: React.Ref<unknown>) => {
        webViewProps = props;
        React.useImperativeHandle(ref, () => ({
          injectJavaScript: mockInjectJavaScript,
          reload: jest.fn(),
        }));
        return React.createElement(View, { testID: 'connect-webview' });
      }
    ),
  };
});

const mockFcState = {
  hideExport: false,
  loads: 0,
  collect: jest.fn(),
};

jest.mock('@stripe/react-native-core', () => {
  const actual = jest.requireActual('@stripe/react-native-core');
  return {
    ...actual,
    useStripeClient: jest.fn(() => null),
    SYSTEM_INFO: {
      sdkVersion: '0.0.0-test',
      osVersion: '17.0',
      deviceType: 'ios',
      appName: 'HostApp',
      appVersion: '1.2.3',
      isNewArchitecture: true,
      reactNativeVersion: '0.87.0',
    },
  };
});

jest.mock(
  '@stripe/react-native-financial-connections',
  () => {
    mockFcState.loads += 1;
    return {
      get collectBankAccountToken() {
        if (mockFcState.hideExport) {
          return undefined;
        }
        return (...args: unknown[]) => mockFcState.collect(...args);
      },
    };
  },
  { virtual: true }
);

import React from 'react';
import { act, render } from '@testing-library/react-native';
import { TurboModuleRegistry, type TurboModule } from 'react-native';
import { CanceledError, type StripeClient } from '@stripe/react-native-core';
import vm from 'vm';
import { StripeConnectProvider } from '../src';
import { EmbeddedComponent } from '../src/EmbeddedComponent';

const CONNECT_ORIGIN = 'https://connect-js.stripe.com';
const WRAPPER_PATH = '/v1.0/react_native_webview.html';

const session = { accounts: [{ id: 'fca_1' }] };
const bankAccount = {
  id: 'ba_123',
  bankName: 'Test Bank',
  accountHolderName: 'Jane',
  accountHolderType: 'individual',
  currency: 'usd',
  country: 'US',
  routingNumber: '110000000',
  fingerprint: 'fp',
  last4: '6789',
  status: 'new',
};
const token = {
  id: 'btok_token',
  livemode: false,
  used: false,
  type: 'BankAccount' as const,
  created: 1000000,
  bankAccount,
};

function provider(
  client: StripeClient = { publishableKey: 'pk_test_123' } as StripeClient
) {
  return (
    <StripeConnectProvider
      client={client}
      getClientSecret={async () => 'acct_secret'}
    >
      <EmbeddedComponent component="account-onboarding" componentProps={{}} />
    </StripeConnectProvider>
  );
}

function readReply(script: string) {
  const callSetterWithSerializableValue = jest.fn();
  vm.runInNewContext(script, {
    window: {
      location: { origin: CONNECT_ORIGIN, pathname: WRAPPER_PATH },
      callSetterWithSerializableValue,
      ReactNativeWebView: { documentId: 'doc_test' },
    },
  });
  return callSetterWithSerializableValue.mock.calls[0][0] as {
    setter: string;
    value: {
      id: string;
      financialConnectionsSession: { accounts: unknown } | null;
      token: unknown;
      error: { code: string; message: string } | null;
    };
  };
}

function lastReply() {
  const calls = mockInjectJavaScript.mock.calls;
  const script = calls[calls.length - 1]?.[0] as string | undefined;
  if (!script) {
    throw new Error('Connect.js was not updated');
  }
  return readReply(script);
}

function envelope(message: unknown): string {
  const match = /var token = ("(?:\\.|[^"\\])*")/.exec(
    webViewProps.injectedJavaScriptBeforeContentLoaded
  );
  if (!match?.[1]) {
    throw new Error('missing bridge token');
  }
  return JSON.stringify({
    token: JSON.parse(match[1]),
    documentId: 'doc_test',
    message: JSON.stringify(message),
  });
}

async function send(message: unknown) {
  await act(async () => {
    await webViewProps.onMessage({
      nativeEvent: { data: envelope(message) },
    });
  });
}

describe('Connect openFinancialConnections', () => {
  let nativeModule: object | null;

  beforeEach(() => {
    mockInjectJavaScript.mockClear();
    mockFcState.hideExport = false;
    mockFcState.collect.mockReset();
    nativeModule = { collectBankAccountToken: true };
    jest.spyOn(TurboModuleRegistry, 'get').mockImplementation((name) => {
      if (name === 'StripeFinancialConnections') {
        return nativeModule as TurboModule | null;
      }
      return null;
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('does not load Financial Connections until Connect.js asks', async () => {
    render(provider());
    await send({ type: 'pageDidLoad' });
    await send({ type: 'debug', data: 'idle' });
    expect(mockFcState.loads).toBe(0);
    expect(mockFcState.collect).not.toHaveBeenCalled();
    expect(mockInjectJavaScript).not.toHaveBeenCalled();
  });

  it('rejects a request that cannot name the Financial Connections result', async () => {
    render(provider());
    await send({ type: 'openFinancialConnections' });
    await send({ type: 'openFinancialConnections', data: null });
    await send({ type: 'openFinancialConnections', data: ['id'] });
    await send({ type: 'openFinancialConnections', data: { id: 4 } });
    expect(mockFcState.loads).toBe(0);
    expect(mockInjectJavaScript).not.toHaveBeenCalled();
  });

  it('posts parameter errors without loading Financial Connections', async () => {
    render(provider());
    await send({
      type: 'openFinancialConnections',
      data: { id: 'req_secret', clientSecret: '' },
    });
    await send({
      type: 'openFinancialConnections',
      data: { id: 'req_type', clientSecret: 5 },
    });
    await send({
      type: 'openFinancialConnections',
      data: { id: 'req_account', clientSecret: 'cs', connectedAccountId: 5 },
    });
    expect(mockFcState.loads).toBe(0);
    expect(mockFcState.collect).not.toHaveBeenCalled();
    const scripts = mockInjectJavaScript.mock.calls.map((call) =>
      readReply(call[0] as string)
    );
    expect(scripts.map((script) => script.value.error?.code)).toEqual([
      'InvalidClientSecret',
      'InvalidClientSecret',
      'InvalidConnectedAccountId',
    ]);
  });

  it('posts an install error when collectBankAccountToken is not exported', async () => {
    mockFcState.hideExport = true;
    render(provider());
    await send({
      type: 'openFinancialConnections',
      data: { id: 'req_export', clientSecret: 'cs_secret' },
    });
    expect(mockFcState.collect).not.toHaveBeenCalled();
    expect(lastReply().value.error).toEqual({
      code: 'FinancialConnectionsUnavailable',
      message:
        'Install @stripe/react-native-financial-connections to link a bank account.',
    });
  });

  it('posts an install error when the native module is missing', async () => {
    nativeModule = null;
    render(provider());
    await send({
      type: 'openFinancialConnections',
      data: {
        id: 'req_native',
        clientSecret: 'cs_secret',
        connectedAccountId: null,
      },
    });
    expect(mockFcState.loads).toBe(1);
    expect(mockFcState.collect).not.toHaveBeenCalled();
    expect(lastReply().value.error).toEqual({
      code: 'FinancialConnectionsUnavailable',
      message:
        'Install @stripe/react-native-financial-connections to link a bank account.',
    });
  });

  it('collects a bank account token for the client installed at call time', async () => {
    const first = {
      publishableKey: 'pk_test_123',
      iosUrlScheme: 'first',
    } as StripeClient;
    const second = {
      publishableKey: 'pk_test_123',
      iosUrlScheme: 'second',
    } as StripeClient;
    mockFcState.collect.mockResolvedValue({ session, token });
    const { rerender } = render(provider(first));
    rerender(provider(second));
    await send({
      type: 'openFinancialConnections',
      data: {
        id: 'req_ok',
        clientSecret: 'cs_secret',
        connectedAccountId: 'acct_connected',
      },
    });
    expect(mockFcState.collect).toHaveBeenCalledWith(second, 'cs_secret', {
      connectedAccountId: 'acct_connected',
    });
    expect(lastReply()).toEqual({
      setter: 'setCollectMobileFinancialConnectionsResult',
      value: {
        id: 'req_ok',
        financialConnectionsSession: { accounts: session.accounts },
        token: {
          id: 'btok_token',
          object: 'token',
          type: 'bank_account',
          used: false,
          livemode: false,
          created: 1000000,
          bank_account: {
            id: 'ba_123',
            object: 'bank_account',
            account_holder_name: 'Jane',
            account_holder_type: 'individual',
            bank_name: 'Test Bank',
            country: 'US',
            currency: 'usd',
            fingerprint: 'fp',
            last4: '6789',
            routing_number: '110000000',
            status: 'new',
          },
        },
        error: null,
      },
    });
  });

  it('forwards a session without a token and omits an absent connected account', async () => {
    mockFcState.collect.mockResolvedValue({
      session,
      token: { ...token, bankAccount: null },
    });
    render(provider());
    await send({
      type: 'openFinancialConnections',
      data: { id: 'req_null_bank', clientSecret: 'cs_secret' },
    });
    expect(mockFcState.collect).toHaveBeenCalledWith(
      expect.objectContaining({ publishableKey: 'pk_test_123' }),
      'cs_secret',
      undefined
    );
    expect(lastReply().value.token).toEqual({
      id: 'btok_token',
      object: 'token',
      type: 'bank_account',
      used: false,
      livemode: false,
      created: 1000000,
      bank_account: null,
    });

    mockFcState.collect.mockResolvedValue({ session, token: null });
    await send({
      type: 'openFinancialConnections',
      data: { id: 'req_no_token', clientSecret: 'cs_secret' },
    });
    expect(lastReply()).toEqual({
      setter: 'setCollectMobileFinancialConnectionsResult',
      value: {
        id: 'req_no_token',
        financialConnectionsSession: { accounts: session.accounts },
        token: null,
        error: null,
      },
    });
  });

  it('reports a result that finished without a session', async () => {
    mockFcState.collect.mockResolvedValue({});
    render(provider());
    await send({
      type: 'openFinancialConnections',
      data: { id: 'req_empty', clientSecret: 'cs_secret' },
    });
    expect(lastReply().value.error).toEqual({
      code: 'UnexpectedError',
      message: 'Financial Connections completed without a session',
    });
  });

  it('reports cancellation without an error', async () => {
    mockFcState.collect.mockRejectedValueOnce(new CanceledError('closed'));
    mockFcState.collect.mockRejectedValueOnce({
      code: 'Canceled',
      message: 'closed',
    });
    render(provider());
    await send({
      type: 'openFinancialConnections',
      data: { id: 'req_cancel', clientSecret: 'cs_secret' },
    });
    expect(lastReply().value).toEqual({
      id: 'req_cancel',
      financialConnectionsSession: null,
      token: null,
      error: null,
    });
    await send({
      type: 'openFinancialConnections',
      data: { id: 'req_cancel_plain', clientSecret: 'cs_secret' },
    });
    expect(lastReply().value.error).toBeNull();
  });

  it('forwards Financial Connections failures and unexpected throws', async () => {
    render(provider());
    mockFcState.collect.mockRejectedValueOnce({
      code: 'Failed',
      message: 'Native error',
    });
    await send({
      type: 'openFinancialConnections',
      data: { id: 'req_failed', clientSecret: 'cs_secret' },
    });
    expect(lastReply().value.error).toEqual({
      code: 'Failed',
      message: 'Native error',
    });

    mockFcState.collect.mockRejectedValueOnce(new Error('Rejected'));
    await send({
      type: 'openFinancialConnections',
      data: { id: 'req_error', clientSecret: 'cs_secret' },
    });
    expect(lastReply().value.error).toEqual({
      code: 'UnexpectedError',
      message: 'Rejected',
    });

    mockFcState.collect.mockRejectedValueOnce('nope');
    await send({
      type: 'openFinancialConnections',
      data: { id: 'req_string', clientSecret: 'cs_secret' },
    });
    expect(lastReply().value.error).toEqual({
      code: 'UnexpectedError',
      message: 'An unexpected error occurred during Financial Connections',
    });

    mockFcState.collect.mockRejectedValueOnce({ code: 1, message: 'x' });
    await send({
      type: 'openFinancialConnections',
      data: { id: 'req_code', clientSecret: 'cs_secret' },
    });
    expect(lastReply().value.error?.code).toBe('UnexpectedError');

    mockFcState.collect.mockRejectedValueOnce({ code: 'Failed', message: 2 });
    await send({
      type: 'openFinancialConnections',
      data: { id: 'req_message', clientSecret: 'cs_secret' },
    });
    expect(lastReply().value.error).toEqual({
      code: 'UnexpectedError',
      message: 'An unexpected error occurred during Financial Connections',
    });
  });

  it('rejects a second request while a collection is in progress', async () => {
    let finish: (value: { session: typeof session }) => void = () => {};
    mockFcState.collect.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    render(provider());
    let first: Promise<void> | undefined;
    await act(async () => {
      first = webViewProps.onMessage({
        nativeEvent: {
          data: envelope({
            type: 'openFinancialConnections',
            data: { id: 'req_first', clientSecret: 'cs_secret' },
          }),
        },
      });
      await Promise.resolve();
    });
    await send({
      type: 'openFinancialConnections',
      data: { id: 'req_second', clientSecret: 'cs_secret' },
    });
    expect(lastReply().value).toMatchObject({
      id: 'req_second',
      error: {
        code: 'AlreadyInProgress',
        message: 'Financial Connections flow already in progress',
      },
    });
    await act(async () => {
      finish({ session });
      await first;
    });
    expect(mockFcState.collect).toHaveBeenCalledTimes(1);
  });
});
