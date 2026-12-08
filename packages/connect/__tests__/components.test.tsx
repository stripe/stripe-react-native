const mockInjectJavaScript = jest.fn();
const loadedUris: string[] = [];
let webViewProps: {
  source: { uri: string };
  userAgent: string;
  style?: StyleProp<ViewStyle>;
  injectedJavaScriptBeforeContentLoaded: string;
  injectedJavaScriptObject?: unknown;
  originWhitelist: string[];
  onMessage: (event: { nativeEvent: { data: string } }) => Promise<void>;
  onShouldStartLoadWithRequest: (request: { url: string }) => boolean;
  onOpenWindow: (event: { nativeEvent: { targetUrl: string } }) => void;
};

jest.mock('react-native-webview', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    WebView: React.forwardRef(
      (props: typeof webViewProps, ref: React.Ref<unknown>) => {
        webViewProps = props;
        loadedUris.push(props.source.uri);
        React.useImperativeHandle(ref, () => ({
          injectJavaScript: mockInjectJavaScript,
        }));
        return React.createElement(View, { testID: 'connect-webview' });
      }
    ),
  };
});

jest.mock('@stripe/react-native-core', () => {
  const actual = jest.requireActual('@stripe/react-native-core');
  return {
    ...actual,
    useStripeClient: jest.fn(() => null),
  };
});

import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';
import {
  Linking,
  Modal,
  Platform,
  StatusBar,
  StyleSheet,
  View,
  type EmitterSubscription,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useStripeClient, type StripeClient } from '@stripe/react-native-core';
import {
  AccountOnboarding,
  PaymentDetails,
  Payments,
  Payouts,
  StripeConnectProvider,
} from '../src';
import { useConnectContext } from '../src/context';
import { EmbeddedComponent } from '../src/EmbeddedComponent';
import vm from 'vm';
import {
  connectPageUrl,
  connectUserAgent,
  deliverToWrapper,
  setterScript,
  updateInstanceScript,
} from '../src/connectPage';
import type { AppearanceOptions, CollectionOptions } from '../src/types';

const useClient = useStripeClient as jest.MockedFunction<
  typeof useStripeClient
>;
const originalOS = Platform.OS;

function stripeClient(publishableKey: string): StripeClient {
  return { publishableKey } as StripeClient;
}

function provider(
  ui: React.ReactElement,
  options: {
    client?: StripeClient;
    getClientSecret?: () => Promise<string>;
    appearance?: AppearanceOptions;
    locale?: string;
    fonts?: Array<{ cssSrc: string }>;
  } = {}
) {
  return (
    <StripeConnectProvider
      client={options.client ?? stripeClient('pk_test_123')}
      getClientSecret={options.getClientSecret ?? (async () => 'acct_secret')}
      appearance={options.appearance}
      locale={options.locale}
      fonts={options.fonts}
    >
      {ui}
    </StripeConnectProvider>
  );
}

function readInjected(script: string): {
  initParams: {
    appearance?: { variables?: { fontFamily?: string; colorPrimary?: string } };
    locale?: string;
    fonts?: Array<{ cssSrc: string }>;
  };
  initComponentProps?: {
    setDefaultFilters?: { status?: string[]; date?: { after?: string } };
  };
} {
  const sandbox: {
    window: { ReactNativeWebView?: { injectedObjectJson?: () => string } };
  } = { window: {} };
  vm.runInNewContext(script, sandbox);
  const read = sandbox.window.ReactNativeWebView?.injectedObjectJson;
  if (!read) {
    throw new Error('Connect.js injected object was not defined');
  }
  return JSON.parse(read());
}

async function send(message: unknown) {
  const data = typeof message === 'string' ? message : JSON.stringify(message);
  await act(async () => {
    await webViewProps.onMessage({ nativeEvent: { data } });
  });
}

describe('Connect embedded components', () => {
  let urlListener: ((event: { url: string }) => void) | undefined;
  const removeListener = jest.fn();

  beforeEach(() => {
    mockInjectJavaScript.mockClear();
    loadedUris.length = 0;
    removeListener.mockClear();
    urlListener = undefined;
    useClient.mockReturnValue(null);
    Platform.OS = originalOS;
    const openURL = jest
      .spyOn(Linking, 'openURL')
      .mockImplementation(() => Promise.resolve());
    openURL.mockClear();
    jest
      .spyOn(Linking, 'addEventListener')
      .mockImplementation((_type, handler) => {
        urlListener = handler as (event: { url: string }) => void;
        return { remove: removeListener } as unknown as EmitterSubscription;
      });
  });

  afterEach(() => {
    Platform.OS = originalOS;
    jest.restoreAllMocks();
  });

  it('requires a StripeConnectProvider', () => {
    expect(() => render(<Payments />)).toThrow(
      'Connect components must be rendered inside StripeConnectProvider.'
    );
  });

  it('requires a client prop or StripeClientProvider', () => {
    expect(() =>
      render(
        <StripeConnectProvider getClientSecret={async () => 'acct_secret'}>
          <Payments />
        </StripeConnectProvider>
      )
    ).toThrow(
      'StripeConnectProvider requires a StripeClient. Pass the client prop or render it inside StripeClientProvider.'
    );
  });

  it('uses the context client when the client prop is omitted', () => {
    useClient.mockReturnValue(stripeClient('pk_test_context'));
    render(
      <StripeConnectProvider getClientSecret={async () => 'acct_secret'}>
        <Payouts />
      </StripeConnectProvider>
    );
    expect(webViewProps.source.uri).toBe(
      connectPageUrl('payouts', 'pk_test_context')
    );
  });

  it('loads Connect.js with each provider publishable key', () => {
    render(
      <>
        <StripeConnectProvider
          client={stripeClient('pk_test_one')}
          getClientSecret={async () => 'secret-one'}
        >
          <Payments />
        </StripeConnectProvider>
        <StripeConnectProvider
          client={stripeClient('pk_test_two')}
          getClientSecret={async () => 'secret-two'}
        >
          <Payments />
        </StripeConnectProvider>
      </>
    );
    expect(loadedUris).toEqual([
      connectPageUrl('payments', 'pk_test_one'),
      connectPageUrl('payments', 'pk_test_two'),
    ]);
  });

  it('uses the client prop publishable key', () => {
    useClient.mockReturnValue(stripeClient('pk_test_context'));
    const { rerender } = render(
      provider(<Payments />, { client: stripeClient('pk_test_explicit') })
    );
    expect(webViewProps.source.uri).toBe(
      connectPageUrl('payments', 'pk_test_explicit')
    );
    expect(webViewProps.userAgent).toBe(connectUserAgent());
    expect(webViewProps.originWhitelist).toEqual(['*']);
    expect(webViewProps.injectedJavaScriptObject).toBeUndefined();
    rerender(provider(<Payments />, { client: stripeClient('pk_test_next') }));
    expect(webViewProps.source.uri).toBe(
      connectPageUrl('payments', 'pk_test_next')
    );
  });

  it('keeps the module user agent when the platform changes after load', () => {
    const { rerender } = render(provider(<Payments />));
    const agent = webViewProps.userAgent;
    expect(agent).toBe(connectUserAgent());
    Platform.OS = Platform.OS === 'android' ? 'ios' : 'android';
    rerender(provider(<Payments />));
    expect(webViewProps.userAgent).toBe(agent);
    expect(connectUserAgent()).not.toBe(agent);
  });

  it('injects only changed setters in one script', () => {
    const first = { setPayment: 'py_1', setNote: 'a' };
    const { rerender } = render(
      provider(
        <EmbeddedComponent component="payment-details" componentProps={first} />
      )
    );
    expect(mockInjectJavaScript).not.toHaveBeenCalled();
    rerender(
      provider(
        <EmbeddedComponent
          component="payment-details"
          componentProps={{ setPayment: 'py_2', setNote: 'a' }}
        />
      )
    );
    expect(mockInjectJavaScript).toHaveBeenCalledTimes(1);
    expect(mockInjectJavaScript).toHaveBeenCalledWith(
      setterScript('setPayment', 'py_2')
    );
    mockInjectJavaScript.mockClear();
    rerender(
      provider(
        <EmbeddedComponent
          component="payment-details"
          componentProps={{ setPayment: 'py_2', setNote: 'a' }}
        />
      )
    );
    expect(mockInjectJavaScript).not.toHaveBeenCalled();
  });

  it('keeps the WebView source and navigation handlers stable for the same page', () => {
    const { rerender } = render(provider(<Payments />));
    const source = webViewProps.source;
    const onShouldStart = webViewProps.onShouldStartLoadWithRequest;
    const onOpen = webViewProps.onOpenWindow;
    rerender(provider(<Payments />));
    expect(webViewProps.source).toBe(source);
    expect(webViewProps.onShouldStartLoadWithRequest).toBe(onShouldStart);
    expect(webViewProps.onOpenWindow).toBe(onOpen);
    expect(webViewProps.source.uri).toBe(
      connectPageUrl('payments', 'pk_test_123')
    );
  });

  it('keeps getClientSecret stable and calls the latest function', async () => {
    const seen: Array<() => Promise<string>> = [];
    const Consumer = React.memo(function ConnectConsumer() {
      const value = useConnectContext();
      seen.push(value.getClientSecret);
      return null;
    });
    const first = jest.fn(async () => 'secret-a');
    const second = jest.fn(async () => 'secret-b');
    const { rerender } = render(
      provider(<Consumer />, { getClientSecret: first })
    );
    rerender(provider(<Consumer />, { getClientSecret: second }));
    expect(seen).toHaveLength(1);
    await expect(seen[0]!()).resolves.toBe('secret-b');
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
    rerender(
      provider(<Consumer />, {
        getClientSecret: second,
        appearance: { variables: { colorPrimary: '#635BFF' } },
      })
    );
    expect(seen).toHaveLength(2);
    expect(seen[1]).toBe(seen[0]);
  });

  it('loads payments with filters, fonts, and appearance', () => {
    const after = new Date('2024-01-01T00:00:00.000Z');
    render(
      provider(
        <Payments
          defaultFilters={{
            status: ['successful', 'pending'],
            date: { after },
          }}
          style={{ flex: 1, backgroundColor: '#abcdef' }}
        />,
        {
          appearance: {
            variables: { fontFamily: 'Georgia', colorPrimary: '#111111' },
          },
          locale: 'en',
          fonts: [{ cssSrc: 'https://example.com/font.css' }],
        }
      )
    );
    const script = webViewProps.injectedJavaScriptBeforeContentLoaded;
    expect(webViewProps.source.uri).toBe(
      connectPageUrl('payments', 'pk_test_123')
    );
    expect(readInjected(script)).toEqual({
      initParams: {
        appearance: {
          variables: { fontFamily: 'Georgia', colorPrimary: '#111111' },
        },
        locale: 'en',
        fonts: [{ cssSrc: 'https://example.com/font.css' }],
      },
      initComponentProps: {
        setDefaultFilters: {
          status: ['successful', 'pending'],
          date: { after: '2024-01-01T00:00:00.000Z' },
        },
      },
    });
    expect(StyleSheet.flatten(webViewProps.style)).toMatchObject({
      flex: 1,
      backgroundColor: '#abcdef',
    });
    expect(mockInjectJavaScript).not.toHaveBeenCalled();
  });

  it('fills the default font and pushes appearance and filter updates', () => {
    const filters = { status: ['pending' as const] };
    const nextFilters = { status: ['successful' as const] };
    const { rerender } = render(
      provider(<Payments defaultFilters={filters} />, {
        appearance: { variables: { colorPrimary: '#111111' } },
        locale: 'en',
      })
    );
    expect(webViewProps.injectedJavaScriptBeforeContentLoaded).toContain(
      'system-ui'
    );
    rerender(
      provider(<Payments defaultFilters={filters} />, {
        appearance: { variables: { colorPrimary: '#111111' } },
        locale: 'fr',
      })
    );
    expect(mockInjectJavaScript).toHaveBeenCalledWith(
      updateInstanceScript({ variables: { colorPrimary: '#111111' } }, 'fr')
    );
    mockInjectJavaScript.mockClear();
    rerender(
      provider(<Payments defaultFilters={nextFilters} />, {
        appearance: { variables: { colorPrimary: '#635BFF' } },
        locale: 'fr',
      })
    );
    expect(mockInjectJavaScript).toHaveBeenCalledWith(
      updateInstanceScript({ variables: { colorPrimary: '#635BFF' } }, 'fr')
    );
    expect(mockInjectJavaScript).toHaveBeenCalledWith(
      setterScript('setDefaultFilters', nextFilters)
    );
    const reloaded = readInjected(
      webViewProps.injectedJavaScriptBeforeContentLoaded
    );
    expect(reloaded.initParams.locale).toBe('fr');
    expect(reloaded.initParams.appearance?.variables?.colorPrimary).toBe(
      '#635BFF'
    );
    expect(reloaded.initParams.appearance?.variables?.fontFamily).toContain(
      'system-ui'
    );
    expect(reloaded.initComponentProps).toEqual({
      setDefaultFilters: nextFilters,
    });
    rerender(
      provider(<Payments defaultFilters={nextFilters} />, {
        appearance: {
          variables: { fontFamily: 'Georgia', colorPrimary: '#635BFF' },
        },
        locale: 'fr',
        fonts: [{ cssSrc: 'https://example.com/font-next.css' }],
      })
    );
    expect(
      readInjected(webViewProps.injectedJavaScriptBeforeContentLoaded)
    ).toEqual({
      initParams: {
        appearance: {
          variables: { fontFamily: 'Georgia', colorPrimary: '#635BFF' },
        },
        locale: 'fr',
        fonts: [{ cssSrc: 'https://example.com/font-next.css' }],
      },
      initComponentProps: {
        setDefaultFilters: nextFilters,
      },
    });
  });

  it('resolves fetchClientSecret into the Connect.js page', async () => {
    const getClientSecret = jest.fn(async () => 'say "hi"\\');
    render(provider(<Payments />, { getClientSecret }));
    await send({ type: 'fetchClientSecret' });
    expect(getClientSecret).toHaveBeenCalledTimes(1);
    expect(mockInjectJavaScript).toHaveBeenCalledWith(
      deliverToWrapper(
        `window.clientSecretDeferred.resolve(${JSON.stringify('say "hi"\\')});`
      )
    );
  });

  it('reports an Account Session failure without the secret', async () => {
    const onLoadError = jest.fn();
    const consoleError = jest
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    const getClientSecret = jest.fn(async () => {
      throw new Error('acct_secret_value');
    });
    render(
      provider(<Payments onLoadError={onLoadError} />, { getClientSecret })
    );
    await send({ type: 'fetchClientSecret' });
    expect(onLoadError).toHaveBeenCalledWith({
      elementTagName: 'payments',
      error: {
        type: 'account_session_create_error',
        message: 'Account Session fetch failed',
      },
    });
    expect(JSON.stringify(onLoadError.mock.calls)).not.toContain(
      'acct_secret_value'
    );
    expect(mockInjectJavaScript).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it('reports an empty or non-string Account Session secret', async () => {
    const onLoadError = jest.fn();
    const getClientSecret = jest.fn(async () => '');
    const { rerender } = render(
      provider(<Payments onLoadError={onLoadError} />, { getClientSecret })
    );
    await send({ type: 'fetchClientSecret' });
    expect(onLoadError).toHaveBeenCalledWith({
      elementTagName: 'payments',
      error: {
        type: 'account_session_create_error',
        message: 'Account Session fetch failed',
      },
    });
    onLoadError.mockClear();
    rerender(
      provider(<Payments onLoadError={onLoadError} />, {
        getClientSecret: async () => 12 as unknown as string,
      })
    );
    await send({ type: 'fetchClientSecret' });
    expect(onLoadError).toHaveBeenCalledTimes(1);
    expect(mockInjectJavaScript).not.toHaveBeenCalled();
  });

  it('ignores a fetch failure when no error handler is set', async () => {
    render(
      provider(<Payments />, {
        getClientSecret: async () => {
          throw new Error('nope');
        },
      })
    );
    await send({ type: 'fetchClientSecret' });
    expect(mockInjectJavaScript).not.toHaveBeenCalled();
  });

  it('forwards page load, loader, and embedded errors', async () => {
    const onPageDidLoad = jest.fn();
    const onLoaderStart = jest.fn();
    const onLoadError = jest.fn();
    render(
      provider(
        <Payouts
          onPageDidLoad={onPageDidLoad}
          onLoaderStart={onLoaderStart}
          onLoadError={onLoadError}
          style={{ flex: 1 }}
        />
      )
    );
    await send({ type: 'pageDidLoad' });
    expect(onPageDidLoad).toHaveBeenCalledTimes(1);
    await send({
      type: 'onSetterFunctionCalled',
      data: {
        setter: 'setOnLoaderStart',
        value: { elementTagName: 'payouts' },
      },
    });
    expect(onLoaderStart).toHaveBeenCalledWith({ elementTagName: 'payouts' });
    const loadError = {
      elementTagName: 'payouts',
      error: { type: 'api_error', message: 'unavailable' },
    };
    await send({
      type: 'onSetterFunctionCalled',
      data: { setter: 'setOnLoadError', value: loadError },
    });
    expect(onLoadError).toHaveBeenCalledWith(loadError);
    expect(StyleSheet.flatten(webViewProps.style)).toMatchObject({ flex: 1 });
  });

  it('ignores page load events when no handler is set', async () => {
    render(provider(<Payouts />));
    await send({ type: 'pageDidLoad' });
    await send({
      type: 'onSetterFunctionCalled',
      data: {
        setter: 'setOnLoaderStart',
        value: { elementTagName: 'payouts' },
      },
    });
    await send({
      type: 'onSetterFunctionCalled',
      data: { setter: 'setOnLoadError', value: { elementTagName: 'payouts' } },
    });
    await send({
      type: 'onSetterFunctionCalled',
      data: { setter: 'setOnClose', value: { closed: true } },
    });
    expect(mockInjectJavaScript).not.toHaveBeenCalled();
  });

  it('ignores malformed and unknown messages', async () => {
    const onLoadError = jest.fn();
    const onPageDidLoad = jest.fn();
    render(
      provider(
        <Payments onLoadError={onLoadError} onPageDidLoad={onPageDidLoad} />
      )
    );
    await send('{');
    await send('null');
    await send(12);
    await send({ type: 1 });
    await send({ type: 'debug', data: 'acct_secret_value' });
    await send({ type: 'onSetterFunctionCalled' });
    await send({
      type: 'onSetterFunctionCalled',
      data: { setter: 'set', value: { step: 'nope' } },
    });
    await send({
      type: 'onSetterFunctionCalled',
      data: { setter: 'onExit', value: { step: 'nope' } },
    });
    await send({ type: 'closeWebView' });
    expect(onLoadError).not.toHaveBeenCalled();
    expect(onPageDidLoad).not.toHaveBeenCalled();
    expect(mockInjectJavaScript).not.toHaveBeenCalled();
  });

  it('opens https verification and returns the deep link to Connect.js', async () => {
    const onLoadError = jest.fn();
    const { unmount } = render(
      provider(<Payments onLoadError={onLoadError} />)
    );
    urlListener?.({ url: 'myapp://early' });
    expect(mockInjectJavaScript).not.toHaveBeenCalled();
    await send({
      type: 'openAuthenticatedWebView',
      data: { id: 'req_1', url: 'https://verify.stripe.com/start' },
    });
    expect(Linking.openURL).toHaveBeenCalledWith(
      'https://verify.stripe.com/start'
    );
    urlListener?.({ url: 'myapp://connect' });
    expect(mockInjectJavaScript).toHaveBeenCalledWith(
      deliverToWrapper(
        `window.returnedFromAuthenticatedWebView(${JSON.stringify({
          id: 'req_1',
          url: 'myapp://connect',
        })});`
      )
    );
    unmount();
    expect(removeListener).toHaveBeenCalledTimes(1);
  });

  it('rejects a non-https verification URL', async () => {
    const onLoadError = jest.fn();
    render(provider(<Payments onLoadError={onLoadError} />));
    await send({
      type: 'openAuthenticatedWebView',
      data: { id: 'req_1', url: 'http://verify.stripe.com/start' },
    });
    await send({
      type: 'openAuthenticatedWebView',
      data: { url: 'https://verify.stripe.com/start' },
    });
    await send({
      type: 'openAuthenticatedWebView',
      data: { id: 'req_2', url: 'not a url' },
    });
    await send({
      type: 'openAuthenticatedWebView',
      data: { id: 'req_3' },
    });
    expect(onLoadError).toHaveBeenCalledTimes(4);
    expect(onLoadError).toHaveBeenCalledWith({
      elementTagName: 'payments',
      error: {
        type: 'authentication_error',
        message: 'Authenticated verification URL must be https.',
      },
    });
    expect(Linking.openURL).not.toHaveBeenCalled();
  });

  it('ignores a rejected verification open and a missing error handler', async () => {
    jest
      .spyOn(Linking, 'openURL')
      .mockImplementation(() => Promise.reject(new Error('no app')));
    render(provider(<Payments />));
    let opened: Promise<void> | undefined;
    await act(async () => {
      opened = webViewProps.onMessage({
        nativeEvent: {
          data: JSON.stringify({
            type: 'openAuthenticatedWebView',
            data: { id: 'req_1', url: 'https://verify.stripe.com/start' },
          }),
        },
      });
      await opened;
    });
    await expect(opened).resolves.toBeUndefined();
    await send({
      type: 'openAuthenticatedWebView',
      data: { id: '', url: 'http://x' },
    });
    expect(Linking.openURL).toHaveBeenCalledWith(
      'https://verify.stripe.com/start'
    );
  });

  it('keeps Stripe navigation in the WebView and opens other links', () => {
    render(provider(<Payments />));
    const page = webViewProps.source.uri;
    expect(webViewProps.onShouldStartLoadWithRequest({ url: page })).toBe(true);
    expect(
      webViewProps.onShouldStartLoadWithRequest({
        url: 'https://verify.stripe.com/start',
      })
    ).toBe(true);
    expect(
      webViewProps.onShouldStartLoadWithRequest({
        url: 'https://connect-js.stripe.com.evil.com/phish',
      })
    ).toBe(false);
    expect(Linking.openURL).toHaveBeenCalledWith(
      'https://connect-js.stripe.com.evil.com/phish'
    );
    webViewProps.onOpenWindow({
      nativeEvent: { targetUrl: 'mailto:support@example.com' },
    });
    expect(Linking.openURL).toHaveBeenCalledWith('mailto:support@example.com');
    webViewProps.onOpenWindow({
      nativeEvent: { targetUrl: 'tel:555' },
    });
    expect(Linking.openURL).toHaveBeenCalledWith('tel:555');
    (Linking.openURL as jest.Mock).mockClear();
    expect(
      webViewProps.onShouldStartLoadWithRequest({
        url: 'http://example.com/plain',
      })
    ).toBe(false);
    webViewProps.onOpenWindow({ nativeEvent: { targetUrl: page } });
    webViewProps.onShouldStartLoadWithRequest({ url: 'custom:payload' });
    expect(Linking.openURL).not.toHaveBeenCalled();
  });

  it('presents account onboarding as a controlled modal', async () => {
    const onExit = jest.fn();
    const onStepChange = jest.fn();
    const collectionOptions: CollectionOptions = {
      fields: 'currently_due',
      futureRequirements: 'include',
    };
    const { rerender, getByText, getByRole, queryByTestId, UNSAFE_getByType } =
      render(
        provider(
          <AccountOnboarding
            title="Complete your account setup"
            open
            onExit={onExit}
            onStepChange={onStepChange}
            collectionOptions={collectionOptions}
            fullTermsOfServiceUrl="https://example.com/tos"
            recipientTermsOfServiceUrl="https://example.com/recipient"
            privacyPolicyUrl="https://example.com/privacy"
          />
        )
      );
    const modal = UNSAFE_getByType(Modal);
    expect(modal.props.visible).toBe(true);
    expect(modal.props.animationType).toBe('slide');
    expect(modal.props.presentationStyle).toBe('fullScreen');
    expect(webViewProps.source.uri).toBe(
      connectPageUrl('account-onboarding', 'pk_test_123')
    );
    const script = webViewProps.injectedJavaScriptBeforeContentLoaded;
    expect(script).toContain('currently_due');
    expect(script).toContain('https://example.com/tos');
    expect(script).toContain('https://example.com/recipient');
    expect(script).toContain('https://example.com/privacy');
    expect(getByText('Complete your account setup')).toBeTruthy();
    expect(StyleSheet.flatten(webViewProps.style)).toEqual({ flex: 1 });
    fireEvent.press(getByRole('button', { name: 'Close' }));
    expect(onExit).toHaveBeenCalledTimes(1);
    await send({
      type: 'onSetterFunctionCalled',
      data: { setter: 'setOnStepChange', value: { step: 'business_details' } },
    });
    expect(onStepChange).toHaveBeenCalledWith({ step: 'business_details' });
    await send({ type: 'closeWebView' });
    expect(onExit).toHaveBeenCalledTimes(2);
    await send({
      type: 'onSetterFunctionCalled',
      data: { setter: 'setOnExit', value: { step: 'complete' } },
    });
    expect(onExit).toHaveBeenCalledWith({ step: 'complete' });
    const nextOptions: CollectionOptions = { fields: 'eventually_due' };
    rerender(
      provider(
        <AccountOnboarding
          title="Complete your account setup"
          open
          onExit={onExit}
          collectionOptions={nextOptions}
        />
      )
    );
    expect(mockInjectJavaScript).toHaveBeenCalledTimes(1);
    expect(mockInjectJavaScript).toHaveBeenCalledWith(
      [
        setterScript('setFullTermsOfServiceUrl', undefined),
        setterScript('setRecipientTermsOfServiceUrl', undefined),
        setterScript('setPrivacyPolicyUrl', undefined),
        setterScript('setCollectionOptions', nextOptions),
      ].join('')
    );
    mockInjectJavaScript.mockClear();
    rerender(
      provider(
        <AccountOnboarding
          title="Complete your account setup"
          open
          onExit={onExit}
          collectionOptions={nextOptions}
          fullTermsOfServiceUrl="https://example.com/tos-next"
          recipientTermsOfServiceUrl="https://example.com/recipient-next"
          privacyPolicyUrl="https://example.com/privacy-next"
        />
      )
    );
    expect(mockInjectJavaScript).toHaveBeenCalledTimes(1);
    expect(mockInjectJavaScript).toHaveBeenCalledWith(
      [
        setterScript(
          'setFullTermsOfServiceUrl',
          'https://example.com/tos-next'
        ),
        setterScript(
          'setRecipientTermsOfServiceUrl',
          'https://example.com/recipient-next'
        ),
        setterScript('setPrivacyPolicyUrl', 'https://example.com/privacy-next'),
      ].join('')
    );
    rerender(
      provider(
        <AccountOnboarding
          title="Complete your account setup"
          open={false}
          onExit={onExit}
          collectionOptions={nextOptions}
        />
      )
    );
    expect(UNSAFE_getByType(Modal).props.visible).toBe(false);
    expect(queryByTestId('connect-webview')).toBeNull();
  }, 15_000);

  it('does not load Connect.js while account onboarding is closed', () => {
    const { queryByTestId, rerender } = render(
      provider(<AccountOnboarding open={false} onExit={jest.fn()} />)
    );
    expect(queryByTestId('connect-webview')).toBeNull();
    expect(loadedUris).toEqual([]);
    rerender(provider(<AccountOnboarding open onExit={jest.fn()} />));
    expect(queryByTestId('connect-webview')).toBeTruthy();
    expect(loadedUris).toEqual([
      connectPageUrl('account-onboarding', 'pk_test_123'),
    ]);
  }, 15_000);

  it('pads the onboarding bar for the Android status bar', () => {
    Platform.OS = 'android';
    Object.defineProperty(StatusBar, 'currentHeight', {
      configurable: true,
      value: 42,
    });
    const { UNSAFE_getAllByType, rerender } = render(
      provider(<AccountOnboarding open onExit={jest.fn()} />)
    );
    expect(
      UNSAFE_getAllByType(View).some(
        (node) => node.props.style?.paddingTop === 42
      )
    ).toBe(true);
    Object.defineProperty(StatusBar, 'currentHeight', {
      configurable: true,
      value: 0,
    });
    rerender(provider(<AccountOnboarding open onExit={jest.fn()} />));
    expect(
      UNSAFE_getAllByType(View).some(
        (node) => node.props.style?.paddingTop === 0
      )
    ).toBe(true);
    Object.defineProperty(StatusBar, 'currentHeight', {
      configurable: true,
      value: undefined,
    });
    rerender(provider(<AccountOnboarding open onExit={jest.fn()} />));
    expect(
      UNSAFE_getAllByType(View).some(
        (node) => node.props.style?.paddingTop === 0
      )
    ).toBe(true);
    Platform.OS = 'ios';
    rerender(provider(<AccountOnboarding open onExit={jest.fn()} />));
    expect(
      UNSAFE_getAllByType(View).some(
        (node) => node.props.style?.paddingTop != null
      )
    ).toBe(false);
  }, 15_000);

  it('shows payment details and forwards close', async () => {
    const onClose = jest.fn();
    const { rerender } = render(
      provider(
        <PaymentDetails
          payment="py_123"
          onClose={onClose}
          style={{ flex: 1 }}
        />
      )
    );
    expect(webViewProps.source.uri).toBe(
      connectPageUrl('payment-details', 'pk_test_123')
    );
    expect(webViewProps.injectedJavaScriptBeforeContentLoaded).toContain(
      'py_123'
    );
    await send({
      type: 'onSetterFunctionCalled',
      data: { setter: 'setOnClose', value: { closed: true } },
    });
    expect(onClose).toHaveBeenCalledWith({ closed: true });
    await send({ type: 'closeWebView' });
    expect(onClose).toHaveBeenCalledTimes(1);
    mockInjectJavaScript.mockClear();
    rerender(
      provider(
        <PaymentDetails
          payment="py_456"
          onClose={onClose}
          style={{ flex: 1 }}
        />
      )
    );
    expect(mockInjectJavaScript).toHaveBeenCalledWith(
      setterScript('setPayment', 'py_456')
    );
  });
});
