// Mock dependencies BEFORE imports
import { mockCreateNativeStripeSdkMock } from '../testUtils';

let mockLoadWebView = false;
let mockWebViewComponent: any;
let mockWebViewProps: any;
let mockHostProps: any;
const mockSheetChanged = jest.fn();
const mockResetSheets = jest.fn();

jest.mock('react', () => {
  const React = jest.requireActual('react');
  return {
    ...React,
    useState: (initialState: any) => {
      let resolvedInitialState = initialState;
      if (mockLoadWebView && initialState === null) {
        mockLoadWebView = false;
        resolvedInitialState = { WebView: mockWebViewComponent };
      }
      return React.useState(resolvedInitialState);
    },
  };
});

jest.mock('react-native-webview', () => {
  const React = require('react');
  mockWebViewComponent = React.forwardRef((props: any, ref: any) => {
    mockWebViewProps = props;
    React.useImperativeHandle(ref, () => ({
      injectJavaScript: jest.fn(),
      reload: jest.fn(),
    }));
    return null;
  });
  return { WebView: mockWebViewComponent };
});

jest.mock('../../specs/NativeConnectInlineHost', () => {
  const React = require('react');
  return {
    __esModule: true,
    default: React.forwardRef((props: any, ref: any) => {
      mockHostProps = props;
      React.useImperativeHandle(ref, () => ({}));
      return props.children;
    }),
    Commands: {
      sheetChanged: (...args: any[]) => mockSheetChanged(...args),
      resetSheets: (...args: any[]) => mockResetSheets(...args),
    },
  };
});

jest.mock('../../specs/NativeStripeSdkModule', () =>
  mockCreateNativeStripeSdkMock()
);

import React from 'react';
import { act, render, waitFor } from '@testing-library/react-native';
import { UIManager } from 'react-native';
import vm from 'vm';
import 'react-native-webview';
import {
  ConnectComponentsProvider,
  loadConnectAndInitialize,
} from '../ConnectComponentsProvider';
import {
  ConnectAccountManagement,
  ConnectBalances,
  ConnectEarningsChart,
  ConnectPayments,
  ConnectPayouts,
  ConnectTransactionsList,
  loadConnectAndInitializeWithOverrides,
} from '../dashboardOnly';

describe('dashboard-only Connect components', () => {
  const originalFetch = global.fetch;
  let connectInstance: any;
  let hasViewManagerConfig: jest.SpyInstance;

  beforeAll(() => {
    global.fetch = jest.fn(async () => ({ ok: true })) as any;
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockWebViewProps = undefined;
    mockHostProps = undefined;
    hasViewManagerConfig = jest
      .spyOn(UIManager, 'hasViewManagerConfig')
      .mockReturnValue(true);
    connectInstance = loadConnectAndInitialize({
      publishableKey: 'pk_test_123',
      fetchClientSecret: jest.fn(async () => 'secret_123'),
    });
  });

  afterEach(() => {
    hasViewManagerConfig.mockRestore();
  });

  const renderInProvider = (
    element: React.ReactElement,
    instance = connectInstance
  ) => {
    mockLoadWebView = true;
    return render(
      <ConnectComponentsProvider connectInstance={instance}>
        {element}
      </ConnectComponentsProvider>
    );
  };

  const attach = async () => {
    await waitFor(() => expect(mockHostProps).toBeDefined());
    await act(async () => {
      mockHostProps.onAttach({ nativeEvent: { attached: true } });
    });
  };

  const sendMessage = async (message: object) => {
    const posted: string[] = [];
    const page: any = {
      location: {
        origin: 'https://connect-js.stripe.com',
        pathname: '/v1.0/react_native_webview.html',
        href: mockWebViewProps.source.uri,
      },
      ReactNativeWebView: { postMessage: (data: string) => posted.push(data) },
    };
    page.window = page.top = page;
    vm.createContext(page);
    vm.runInContext(
      mockWebViewProps.injectedJavaScriptBeforeContentLoaded,
      page
    );
    page.ReactNativeWebView.postMessage(JSON.stringify(message));
    await act(async () => {
      await mockWebViewProps.onMessage({ nativeEvent: { data: posted[0] } });
    });
  };

  it('is not exported from the package entry point', () => {
    const packageExports = jest.requireActual('../../index');

    expect(packageExports.ConnectBalances).toBeUndefined();
    expect(packageExports.ConnectAccountManagement).toBeUndefined();
    expect(packageExports.ConnectEarningsChart).toBeUndefined();
    expect(packageExports.ConnectTransactionsList).toBeUndefined();
    expect(
      packageExports.loadConnectAndInitializeWithOverrides
    ).toBeUndefined();
    expect(packageExports.ConnectPayouts).not.toBe(ConnectPayouts);
    expect(packageExports.ConnectPayments).not.toBe(ConnectPayments);
  });

  it('renders payouts full screen by default', async () => {
    renderInProvider(<ConnectPayouts />);
    await waitFor(() => expect(mockWebViewProps).toBeDefined());

    expect(mockHostProps).toBeUndefined();
    expect(mockWebViewProps.source.uri).toContain('#component=payouts');
    expect(mockWebViewProps.source.uri).not.toContain('mobileInline');
  });

  it('renders payouts inline when asked', async () => {
    renderInProvider(<ConnectPayouts inline />);
    await attach();

    expect(mockWebViewProps.source.uri).toContain('#component=payouts');
    expect(mockWebViewProps.source.uri).toContain('&mobileInline=true');
  });

  it('renders payments inline when asked', async () => {
    renderInProvider(<ConnectPayments inline />);
    await attach();

    expect(mockWebViewProps.source.uri).toContain('#component=payments');
    expect(mockWebViewProps.source.uri).toContain('&mobileInline=true');
  });

  it('renders balances inline when asked', async () => {
    renderInProvider(<ConnectBalances inline />);
    await attach();

    expect(mockWebViewProps.source.uri).toContain('#component=balances');
    expect(mockWebViewProps.source.uri).toContain('&mobileInline=true');
  });

  it('renders account management inline when asked', async () => {
    renderInProvider(<ConnectAccountManagement inline />);
    await attach();

    expect(mockWebViewProps.source.uri).toContain(
      '#component=account-management'
    );
    expect(mockWebViewProps.source.uri).toContain('&mobileInline=true');
  });

  it('renders the earnings chart inline when asked', async () => {
    renderInProvider(<ConnectEarningsChart inline />);
    await attach();

    expect(mockWebViewProps.source.uri).toContain('#component=earnings-chart');
    expect(mockWebViewProps.source.uri).toContain('&mobileInline=true');
  });

  it('renders the transactions list inline when asked', async () => {
    renderInProvider(<ConnectTransactionsList inline />);
    await attach();

    expect(mockWebViewProps.source.uri).toContain(
      '#component=transactions-list'
    );
    expect(mockWebViewProps.source.uri).toContain('&mobileInline=true');
  });

  it('reports an inline component content height in dp', async () => {
    const onContentHeightChange = jest.fn();
    renderInProvider(
      <ConnectBalances inline onContentHeightChange={onContentHeightChange} />
    );
    await attach();

    await sendMessage({
      type: 'componentHeightChanged',
      data: { height: 240 },
    });

    expect(onContentHeightChange).toHaveBeenCalledWith({ height: 240 });
  });

  it('authenticates with first-party credentials', async () => {
    const instance = loadConnectAndInitializeWithOverrides({
      overrides: {
        apiKey: 'ek_test_123',
        merchantId: 'acct_merchant',
        platformId: 'acct_platform',
        livemode: false,
      },
    });
    renderInProvider(<ConnectPayouts />, instance);
    await waitFor(() => expect(mockWebViewProps).toBeDefined());

    const uri = mockWebViewProps.source.uri;
    expect(uri).toContain('apiKeyOverride=ek_test_123');
    expect(uri).toContain('merchantIdOverride=acct_merchant');
    expect(uri).toContain('platformIdOverride=acct_platform');
    expect(uri).toContain('livemodeOverride=false');
  });
});
