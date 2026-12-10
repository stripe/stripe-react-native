const mockInjectJavaScript = jest.fn();
let webViewProps: {
  source: { uri?: string; html?: string };
  style?: unknown;
  onMessage: (event: { nativeEvent: { data: string } }) => Promise<void>;
  onLoadStart?: () => void;
  javaScriptCanOpenWindowsAutomatically?: boolean;
  injectedJavaScriptBeforeContentLoaded: string;
};
let hostProps: {
  onAttach: (event: { nativeEvent: { attached: boolean } }) => void;
  onOpenUrl: (event: { nativeEvent: { url: string } }) => void;
  sheetBackgroundColor?: string;
  scriptsRevision?: number;
  style?: unknown;
  children?: React.ReactNode;
};
let mockAssignHostRef = true;
const mockSheetChanged = jest.fn();
const mockResetSheets = jest.fn();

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
        return React.createElement(View, null);
      }
    ),
  };
});

jest.mock('../src/specs/NativeConnectInlineHost', () => {
  const React = require('react');
  return {
    __esModule: true,
    default: React.forwardRef(
      (props: typeof hostProps, ref: React.Ref<unknown>) => {
        hostProps = props;
        React.useImperativeHandle(ref, () =>
          mockAssignHostRef ? { host: true } : null
        );
        return props.children;
      }
    ),
    Commands: {
      sheetChanged: (...args: unknown[]) => mockSheetChanged(...args),
      resetSheets: (...args: unknown[]) => mockResetSheets(...args),
    },
  };
});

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

import React from 'react';
import { act, render } from '@testing-library/react-native';
import { Linking, Platform, UIManager } from 'react-native';

import type { StripeClient } from '@stripe/react-native-core';
import { Payments, StripeConnectProvider } from '../src';
import { EmbeddedComponent } from '../src/EmbeddedComponent';
import { ConnectNotificationBanner } from '../src/preview/NotificationBanner';

function testClient(publishableKey: string): StripeClient {
  return { publishableKey } as StripeClient;
}

function bridgeTokenFrom(script: string): string {
  const match = /var token = ("(?:\\.|[^"\\])*")/.exec(script);
  if (!match?.[1]) {
    throw new Error('missing bridge token');
  }
  return JSON.parse(match[1]) as string;
}

function readInjected(script: string): {
  appInfo?: { applicationId?: string };
  initComponentProps?: { setCollectionOptions?: { fields?: string } };
} {
  const hrefMatch = /window\.location\.href === ("(?:\\.|[^"\\])*")/.exec(
    script
  );
  const href = hrefMatch?.[1] ? (JSON.parse(hrefMatch[1]) as string) : '';
  const sandboxWindow: {
    top?: unknown;
    location: { origin: string; pathname: string; href: string };
    ReactNativeWebView?: { injectedObjectJson?: () => string };
  } = {
    location: {
      origin: 'https://connect-js.stripe.com',
      pathname: '/v1.0/react_native_webview.html',
      href,
    },
    ReactNativeWebView: { postMessage() {} } as {
      injectedObjectJson?: () => string;
    },
  };
  sandboxWindow.top = sandboxWindow;
  const vm = require('vm') as typeof import('vm');
  vm.runInNewContext(script, { window: sandboxWindow });
  const read = sandboxWindow.ReactNativeWebView?.injectedObjectJson;
  if (!read) {
    throw new Error('missing injected object');
  }
  return JSON.parse(read());
}

async function send(message: unknown) {
  const data = JSON.stringify({
    token: bridgeTokenFrom(webViewProps.injectedJavaScriptBeforeContentLoaded),
    documentId: 'doc',
    message: JSON.stringify(message),
  });
  await act(async () => {
    await webViewProps.onMessage({ nativeEvent: { data } });
  });
}

describe('connect preview', () => {
  const originalOS = Platform.OS;
  let hasViewManagerConfig: jest.SpyInstance;

  beforeEach(() => {
    mockInjectJavaScript.mockClear();
    mockSheetChanged.mockClear();
    mockResetSheets.mockClear();
    mockAssignHostRef = true;
    hostProps = undefined as unknown as typeof hostProps;
    webViewProps = undefined as unknown as typeof webViewProps;
    Platform.OS = originalOS;
    hasViewManagerConfig = jest
      .spyOn(UIManager, 'hasViewManagerConfig')
      .mockReturnValue(true);
    global.fetch = jest.fn(async () => ({
      ok: true,
    })) as unknown as typeof fetch;
    jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined as never);
  });

  afterEach(() => {
    hasViewManagerConfig.mockRestore();
    jest.restoreAllMocks();
    Platform.OS = originalOS;
  });

  it('ignores inline messages and supplemental calls on a normal component', async () => {
    render(
      <StripeConnectProvider
        client={testClient('pk_test_123')}
        getClientSecret={async () => 'secret'}
      >
        <Payments />
      </StripeConnectProvider>
    );
    await send({ type: 'sheetChanged', data: { sheetId: 's', height: 10 } });
    await send({ type: 'componentHeightChanged', data: { height: 10 } });
    await send({ type: 'callSupplementalFunction', data: {} });
    expect(hostProps).toBeUndefined();
    expect(mockSheetChanged).not.toHaveBeenCalled();
    expect(webViewProps.javaScriptCanOpenWindowsAutomatically).toBeUndefined();
  });

  it('derives livemode from the publishable key and sends no overrides', async () => {
    render(
      <StripeConnectProvider
        client={testClient('pk_live_123')}
        getClientSecret={async () => 'secret'}
      >
        <EmbeddedComponent component="payments" componentProps={{}} />
      </StripeConnectProvider>
    );
    expect(webViewProps.source.uri).not.toContain('Override');
    expect(
      readInjected(webViewProps.injectedJavaScriptBeforeContentLoaded).appInfo
    ).toEqual({});
    const sent = JSON.parse(
      (global.fetch as jest.Mock).mock.calls[0][1].body as string
    );
    expect(sent.app_name).toBe('HostApp');
    expect(sent.app_name).not.toBe('stripe-react-native-connect');
    expect(sent.platform_id).toBeUndefined();
    expect(sent.merchant_id).toBeUndefined();
    expect(sent.livemode).toBe(true);
    expect(sent.react_native_version).toBe('0.87.0');
    expect(sent.is_new_architecture).toBe(true);

    render(
      <StripeConnectProvider
        client={testClient('pk_test_123')}
        getClientSecret={async () => 'secret'}
      >
        <EmbeddedComponent component="payouts" componentProps={{}} />
      </StripeConnectProvider>
    );
    const calls = (global.fetch as jest.Mock).mock.calls;
    const test = JSON.parse(calls[calls.length - 1][1].body as string);
    expect(test.livemode).toBe(false);
  });

  it('reports a load error when the inline host is not registered', () => {
    hasViewManagerConfig.mockReturnValue(false);
    const onLoadError = jest.fn();
    const view = render(
      <StripeConnectProvider
        client={testClient('pk_test_123')}
        getClientSecret={async () => 'secret'}
      >
        <ConnectNotificationBanner onLoadError={onLoadError} />
      </StripeConnectProvider>
    );
    expect(onLoadError).toHaveBeenCalledWith({
      elementTagName: 'stripe-connect-notification-banner',
      error: {
        type: 'render_error',
        message:
          'Native sheets are unavailable, so this component cannot load inline.',
      },
    });
    expect(view.toJSON()).toBeNull();
  });

  it('loads the banner after the host attaches and drives sheet and height messages', async () => {
    const onContentHeightChange = jest.fn();
    const onNotificationsChange = jest.fn();
    render(
      <StripeConnectProvider
        client={testClient('pk_test_123')}
        getClientSecret={async () => 'secret'}
        appearance={{ variables: { colorBackground: '#111111' } }}
      >
        <ConnectNotificationBanner
          collectionOptions={{ fields: 'currently_due' }}
          onContentHeightChange={onContentHeightChange}
          onNotificationsChange={onNotificationsChange}
          style={{ flexGrow: 0 }}
        />
      </StripeConnectProvider>
    );
    expect(webViewProps.source).toEqual({ html: '' });
    expect(hostProps.sheetBackgroundColor).toBe('#111111');
    expect(typeof hostProps.scriptsRevision).toBe('number');
    expect(
      readInjected(webViewProps.injectedJavaScriptBeforeContentLoaded)
        .initComponentProps?.setCollectionOptions
    ).toEqual({ fields: 'currently_due' });

    await act(async () => {
      hostProps.onAttach({ nativeEvent: { attached: true } });
    });
    expect(webViewProps.source.uri).toContain('notification-banner');
    await act(async () => {
      hostProps.onAttach({ nativeEvent: { attached: false } });
    });
    expect(webViewProps.source.uri).toContain('notification-banner');

    await send({ type: 'componentHeightChanged', data: { height: 40 } });
    await send({ type: 'componentHeightChanged', data: { height: 40 } });
    await send({ type: 'componentHeightChanged', data: { height: 'nope' } });
    expect(onContentHeightChange).toHaveBeenCalledTimes(1);
    expect(onContentHeightChange).toHaveBeenCalledWith({ height: 40 });

    await send({
      type: 'sheetChanged',
      data: { sheetId: 'sheet-1', height: 20 },
    });
    await send({ type: 'sheetChanged', data: { height: 20 } });
    expect(mockSheetChanged).toHaveBeenCalledWith(
      { host: true },
      'sheet-1',
      20,
      true
    );

    await send({
      type: 'onSetterFunctionCalled',
      data: {
        setter: 'setOnNotificationsChange',
        value: { total: 2, actionRequired: 1 },
      },
    });
    expect(onNotificationsChange).toHaveBeenCalledWith({
      total: 2,
      actionRequired: 1,
    });

    await act(async () => {
      hostProps.onOpenUrl({ nativeEvent: { url: 'https://example.com/help' } });
    });
    expect(Linking.openURL).toHaveBeenCalledWith('https://example.com/help');
    expect(webViewProps.onLoadStart).toBeUndefined();
  });

  it('uses the default sheet color and skips native commands without a host ref', async () => {
    mockAssignHostRef = false;
    render(
      <StripeConnectProvider
        client={testClient('pk_test_123')}
        getClientSecret={async () => 'secret'}
      >
        <EmbeddedComponent
          component="notification-banner"
          inline
          componentProps={{}}
        />
      </StripeConnectProvider>
    );
    expect(hostProps.sheetBackgroundColor).toBe('#FFFFFF');
    await act(async () => {
      hostProps.onAttach({ nativeEvent: { attached: true } });
    });
    await send({
      type: 'sheetChanged',
      data: { sheetId: 'sheet-1', height: 20, dismissible: false },
    });
    expect(mockSheetChanged).not.toHaveBeenCalled();
    Platform.OS = 'android' as typeof Platform.OS;
    const { rerender } = render(
      <StripeConnectProvider
        client={testClient('pk_test_123')}
        getClientSecret={async () => 'secret'}
      >
        <EmbeddedComponent
          component="notification-banner"
          inline
          componentProps={{}}
        />
      </StripeConnectProvider>
    );
    rerender(
      <StripeConnectProvider
        client={testClient('pk_test_123')}
        getClientSecret={async () => 'secret'}
      >
        <EmbeddedComponent
          component="notification-banner"
          inline
          componentProps={{}}
        />
      </StripeConnectProvider>
    );
    webViewProps.onLoadStart?.();
    expect(mockResetSheets).not.toHaveBeenCalled();
  });

  it('resets sheets when the component page loads on Android', async () => {
    Platform.OS = 'android' as typeof Platform.OS;
    render(
      <StripeConnectProvider
        client={testClient('pk_test_123')}
        getClientSecret={async () => 'secret'}
      >
        <EmbeddedComponent
          component="notification-banner"
          inline
          componentProps={{}}
        />
      </StripeConnectProvider>
    );
    await act(async () => {
      hostProps.onAttach({ nativeEvent: { attached: false } });
    });
    expect(webViewProps.source).toEqual({ html: '' });
    render(
      <StripeConnectProvider
        client={testClient('pk_test_123')}
        getClientSecret={async () => 'secret'}
      >
        <EmbeddedComponent
          component="notification-banner"
          inline
          componentProps={{}}
        />
      </StripeConnectProvider>
    );
    webViewProps.onLoadStart?.();
    expect(mockResetSheets).toHaveBeenCalledWith({ host: true });
  });
});
