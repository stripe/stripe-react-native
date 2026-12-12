import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { CanceledError, SYSTEM_INFO } from '@stripe/react-native-core';
import {
  ActivityIndicator,
  AppState,
  Linking,
  Platform,
  StyleSheet,
  UIManager,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import type { WebViewMessageEvent } from 'react-native-webview';

import { AnalyticsClient } from './analytics/AnalyticsClient';
import { ComponentAnalyticsClient } from './analytics/ComponentAnalyticsClient';
import { createBridgeToken, unwrapBridgeMessage } from './bridgeAuth';
import {
  buildInjectedObjectScript,
  callbackName,
  connectPageUrl,
  CONNECT_JS_ORIGIN,
  CONNECT_USER_AGENT,
  decideNavigation,
  deliverToWrapper,
  isCsvExportUrl,
  isHttpsUrl,
  openExternalUrl,
  setterScript,
  updateInstanceScript,
  withDefaultFontFamily,
  WRAPPER_PATH,
} from './connectPage';
import { loadConnectAuthNative } from './connectNative';
import { useConnectContext } from './context';
import {
  parseComponentHeightChanged,
  parseSheetChanged,
  scriptsRevision,
} from './inline';
import {
  loadCollectBankAccountToken,
  toStripeJsBankAccountToken,
  type CollectBankAccountTokenResult,
} from './financialConnections';
import type { LoadError, LoaderStart } from './types';

type ConnectCallbacks = {
  onExit?: (value?: unknown) => void;
  onStepChange?: (value?: unknown) => void;
  onClose?: (value?: unknown) => void;
  onCloseWebView?: (value?: unknown) => void;
  onAuthChallengeRequired?: (value?: unknown) => void;
  onNotificationsChange?: (value?: unknown) => void;
};

type PendingAuth = {
  id: string;
  documentId: string;
  // The iOS native session resolves its own result, so app resume must not
  // cancel it: the sign-in consent alert makes the app inactive and active.
  awaitsNative?: boolean;
  timeoutId?: ReturnType<typeof setTimeout>;
};

const POLL_MS = 500;
const AUTH_CANCEL_GRACE_MS = 500;
const INLINE_HOST_NAME = 'StripeConnectInlineHost';

type InlineHostModule = {
  default: React.ComponentType<
    React.PropsWithChildren<{
      ref?: React.Ref<object | null>;
      style?: StyleProp<ViewStyle>;
      connectJsOrigin: string;
      scriptsRevision: number;
      sheetBackgroundColor?: string;
      onAttach: (event: { nativeEvent: { attached: boolean } }) => void;
      onOpenUrl: (event: { nativeEvent: { url: string } }) => void;
    }>
  >;
  Commands: {
    sheetChanged: (
      viewRef: object,
      sheetId: string,
      height: number,
      dismissible: boolean
    ) => void;
    resetSheets: (viewRef: object) => void;
  };
};

function loadInlineHost(): InlineHostModule {
  // Metro resolves the static path. Tests replace the module.
  return require('./specs/NativeConnectInlineHost') as InlineHostModule;
}

type ConnectWebView = typeof import('react-native-webview').WebView;

function loadWebView(): ConnectWebView {
  // Metro resolves the literal path. The require stays inside this function so
  // importing @stripe/stripe-react-native does not initialize RNCWebViewModule.
  return (require('react-native-webview') as { WebView: ConnectWebView })
    .WebView;
}

type WebViewHandle = {
  injectJavaScript: (script: string) => void;
  reload: () => void;
};

type ConnectMessage = {
  type?: unknown;
  data?: unknown;
};

const ACCOUNT_SESSION_MESSAGE = 'Account Session fetch failed';
const AUTH_URL_MESSAGE = 'Authenticated verification URL must be https.';

function accountSessionError(component: string): LoadError {
  return {
    elementTagName: component,
    error: {
      type: 'account_session_create_error',
      message: ACCOUNT_SESSION_MESSAGE,
    },
  };
}

function authenticationError(component: string): LoadError {
  return {
    elementTagName: component,
    error: {
      type: 'authentication_error',
      message: AUTH_URL_MESSAGE,
    },
  };
}

type FinancialConnectionsError = {
  code: string;
  message: string;
};

type FinancialConnectionsReply = {
  id: string;
  financialConnectionsSession: { accounts: unknown } | null;
  token: ReturnType<typeof toStripeJsBankAccountToken> | null;
  error: FinancialConnectionsError | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCanceled(error: unknown): boolean {
  if (error instanceof CanceledError) {
    return true;
  }
  return isRecord(error) && error.code === 'Canceled';
}

function throwIfNativeError(result: unknown): void {
  if (!isRecord(result) || !isRecord(result.error)) {
    return;
  }
  const { code, message } = result.error;
  throw new Error(
    typeof message === 'string' && message.length > 0
      ? message
      : `Authenticated web view failed (${String(code)})`
  );
}

function nativeResultUrl(result: unknown): string | null {
  return isRecord(result) && typeof result.url === 'string' ? result.url : null;
}

function financialConnectionsFailure(
  error: unknown
): FinancialConnectionsError {
  if (
    isRecord(error) &&
    typeof error.code === 'string' &&
    typeof error.message === 'string'
  ) {
    return { code: error.code, message: error.message };
  }
  if (error instanceof Error) {
    return { code: 'UnexpectedError', message: error.message };
  }
  return {
    code: 'UnexpectedError',
    message: 'An unexpected error occurred during Financial Connections',
  };
}

function financialConnectionsReply(
  id: string,
  result: {
    session?: { accounts: unknown } | null;
    token?: FinancialConnectionsReply['token'];
    error?: FinancialConnectionsError | null;
  }
): FinancialConnectionsReply {
  if (result.error) {
    return {
      id,
      financialConnectionsSession: null,
      token: null,
      error: result.error,
    };
  }
  if (result.session) {
    return {
      id,
      financialConnectionsSession: { accounts: result.session.accounts },
      token: result.token ?? null,
      error: null,
    };
  }
  return {
    id,
    financialConnectionsSession: null,
    token: null,
    error: null,
  };
}

export function EmbeddedComponent({
  component,
  componentProps,
  callbacks,
  onLoaderStart,
  onLoadError,
  onPageDidLoad,
  style,
  inline = false,
  onContentHeightChange,
}: {
  component: string;
  componentProps: Record<string, unknown>;
  callbacks?: ConnectCallbacks;
  onLoaderStart?: (event: LoaderStart) => void;
  onLoadError?: (event: LoadError) => void;
  onPageDidLoad?: () => void;
  style?: StyleProp<ViewStyle>;
  inline?: boolean;
  onContentHeightChange?: (height: number) => void;
}): React.ReactElement | null {
  const connect = useConnectContext();
  const ref = useRef<WebViewHandle>(null);
  const pendingAuth = useRef<PendingAuth | null>(null);
  const pendingFinancialConnections = useRef<string | null>(null);
  const [bridgeToken] = useState(createBridgeToken);
  const hasLoggedUnauthorized = useRef(false);
  const hasTriedSourceReload = useRef(false);
  const hasBeenViewed = useRef(false);
  const appState = useRef(AppState.currentState);
  const hostRef = useRef<object | null>(null);
  const lastContentHeight = useRef<number | undefined>(undefined);
  const [isInlineHostRegistered] = useState(
    () =>
      !inline ||
      (typeof UIManager.hasViewManagerConfig === 'function' &&
        UIManager.hasViewManagerConfig(INLINE_HOST_NAME))
  );
  const [inlineHostState, setInlineHostState] = useState<
    'pending' | 'attached' | 'failed'
  >('pending');
  const [contentHeight, setContentHeight] = useState(0);
  const pageUrl = useMemo(
    () => connectPageUrl(component, connect.publishableKey),
    [component, connect.publishableKey]
  );
  const componentAnalytics = useMemo(
    () =>
      new ComponentAnalyticsClient(
        new AnalyticsClient({
          sdkVersion: SYSTEM_INFO.sdkVersion,
          osVersion: SYSTEM_INFO.osVersion,
          deviceType: SYSTEM_INFO.deviceType,
          appName: SYSTEM_INFO.appName,
          appVersion: SYSTEM_INFO.appVersion,
          isNewArchitecture: SYSTEM_INFO.isNewArchitecture,
          reactNativeVersion: SYSTEM_INFO.reactNativeVersion,
        }),
        {
          publishableKey: connect.publishableKey,
          livemode: connect.publishableKey.startsWith('pk_live_'),
          component,
        }
      ),
    [component, connect.publishableKey]
  );
  const injectedObject = useMemo(
    () => ({
      initParams: {
        appearance: withDefaultFontFamily(connect.appearance),
        locale: connect.locale,
        fonts: connect.fonts,
      },
      initComponentProps: componentProps,
      appInfo: {},
    }),
    [connect.appearance, connect.locale, connect.fonts, componentProps]
  );
  const injectedScript = useMemo(
    () =>
      buildInjectedObjectScript(injectedObject, {
        token: bridgeToken,
        origin: CONNECT_JS_ORIGIN,
        path: WRAPPER_PATH,
        url: pageUrl,
      }),
    [bridgeToken, injectedObject, pageUrl]
  );
  const textColor =
    connect.appearance?.variables?.colorSecondaryText || '#888888';

  const reply = useCallback((script: string, documentId: string) => {
    ref.current?.injectJavaScript(deliverToWrapper(script, documentId));
  }, []);

  const finishAuth = useCallback(
    (id: string, url: string | null, documentId: string, failed = false) => {
      const pending = pendingAuth.current;
      if (!pending || pending.id !== id) {
        return;
      }
      if (pending.timeoutId) {
        clearTimeout(pending.timeoutId);
      }
      pendingAuth.current = null;
      reply(
        `window.returnedFromAuthenticatedWebView(${JSON.stringify({
          id,
          url,
        })});`,
        documentId
      );
      if (url) {
        componentAnalytics.logAuthenticatedWebViewRedirected(id);
      } else if (!failed) {
        componentAnalytics.logAuthenticatedWebViewCanceled(id);
      }
    },
    [componentAnalytics, reply]
  );

  useEffect(() => {
    componentAnalytics.logComponentCreated();
  }, [componentAnalytics]);

  useEffect(() => {
    if (Platform.OS !== 'ios' || hasTriedSourceReload.current) {
      return undefined;
    }
    hasTriedSourceReload.current = true;
    const timer = setTimeout(() => {
      ref.current?.reload();
    }, 100);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (loadConnectAuthNative()) {
      return undefined;
    }
    const subscription = Linking.addEventListener('url', (event) => {
      const pending = pendingAuth.current;
      if (!pending || !event.url.startsWith('stripe-connect://')) {
        return;
      }
      finishAuth(pending.id, event.url, pending.documentId);
    });
    return () => subscription.remove();
  }, [finishAuth]);

  useEffect(() => {
    if (Platform.OS !== 'android') {
      return undefined;
    }
    const native = loadConnectAuthNative();
    if (!native?.pollAndClearPendingStripeConnectUrls) {
      return undefined;
    }
    const timer = setInterval(() => {
      const pending = pendingAuth.current;
      if (!pending) {
        return;
      }
      native
        .pollAndClearPendingStripeConnectUrls?.()
        .then((urls) => {
          const url = urls?.find((item) =>
            item.startsWith('stripe-connect://')
          );
          if (!url || pendingAuth.current?.id !== pending.id) {
            return;
          }
          native
            .authWebViewDeepLinkHandled?.(pending.id)
            ?.catch(() => undefined);
          finishAuth(pending.id, url, pending.documentId);
        })
        .catch(() => undefined);
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [finishAuth]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      const previous = appState.current;
      const resumed =
        typeof previous === 'string' &&
        /inactive|background/.test(previous) &&
        next === 'active';
      appState.current = next;
      const pending = pendingAuth.current;
      if (!resumed || !pending || pending.awaitsNative || pending.timeoutId) {
        return;
      }
      pending.timeoutId = setTimeout(() => {
        if (pendingAuth.current?.id === pending.id) {
          finishAuth(pending.id, null, pending.documentId);
        }
      }, AUTH_CANCEL_GRACE_MS);
    });
    return () => {
      const pending = pendingAuth.current;
      if (pending?.timeoutId) {
        clearTimeout(pending.timeoutId);
      }
      pendingAuth.current = null;
      subscription.remove();
    };
  }, [finishAuth]);

  const appearanceRef = useRef(connect.appearance);
  const localeRef = useRef(connect.locale);
  useEffect(() => {
    if (
      appearanceRef.current === connect.appearance &&
      localeRef.current === connect.locale
    ) {
      return;
    }
    appearanceRef.current = connect.appearance;
    localeRef.current = connect.locale;
    ref.current?.injectJavaScript(
      updateInstanceScript(connect.appearance, connect.locale)
    );
  }, [connect.appearance, connect.locale]);

  const propsRef = useRef(componentProps);
  useEffect(() => {
    const previous = propsRef.current;
    if (previous === componentProps) {
      return;
    }
    propsRef.current = componentProps;
    const payload: string[] = [];
    for (const [setter, value] of Object.entries(componentProps)) {
      if (previous[setter] !== value) {
        payload.push(setterScript(setter, value));
      }
    }
    if (payload.length > 0) {
      ref.current?.injectJavaScript(payload.join(''));
    }
  }, [componentProps]);

  const onMessage = useCallback(
    async (event: WebViewMessageEvent) => {
      const unwrapped = unwrapBridgeMessage(
        event.nativeEvent.data,
        bridgeToken
      );
      if (!unwrapped) {
        if (!hasLoggedUnauthorized.current) {
          hasLoggedUnauthorized.current = true;
          componentAnalytics.logUnauthorizedMessage();
        }
        return;
      }
      const { documentId } = unwrapped;
      let message: ConnectMessage;
      try {
        message = JSON.parse(unwrapped.message) as ConnectMessage;
      } catch {
        componentAnalytics.logDeserializeMessageError(
          'unknown',
          new Error('malformed bridge message')
        );
        return;
      }
      if (!message || typeof message.type !== 'string') {
        return;
      }
      if (message.type === 'fetchClientSecret') {
        let clientSecret: string;
        try {
          clientSecret = await connect.getClientSecret();
        } catch {
          onLoadError?.(accountSessionError(component));
          return;
        }
        if (typeof clientSecret !== 'string' || clientSecret.length === 0) {
          onLoadError?.(accountSessionError(component));
          return;
        }
        reply(
          `window.clientSecretDeferred.resolve(${JSON.stringify(clientSecret)});`,
          documentId
        );
        return;
      }
      if (message.type === 'pageDidLoad') {
        const pageViewId = isRecord(message.data)
          ? message.data.pageViewId
          : undefined;
        componentAnalytics.logComponentWebPageLoaded(
          typeof pageViewId === 'string' ? pageViewId : undefined
        );
        onPageDidLoad?.();
        return;
      }
      if (message.type === 'componentLoaded') {
        componentAnalytics.logComponentLoaded();
        return;
      }
      if (message.type === 'closeWebView') {
        callbacks?.onCloseWebView?.({});
        return;
      }
      if (message.type === 'openAuthenticatedWebView') {
        const data = message.data as { id?: unknown; url?: unknown } | null;
        const id = typeof data?.id === 'string' ? data.id : '';
        const url = typeof data?.url === 'string' ? data.url : '';
        if (!id || !isHttpsUrl(url)) {
          onLoadError?.(authenticationError(component));
          return;
        }
        const native = loadConnectAuthNative();
        const awaitsNative = native != null && Platform.OS === 'ios';
        pendingAuth.current = { id, documentId, awaitsNative };
        componentAnalytics.logAuthenticatedWebViewOpened(id);
        try {
          if (native && (awaitsNative || Platform.OS === 'android')) {
            const result = await native.openAuthenticatedWebView(id, url);
            throwIfNativeError(result);
            if (awaitsNative) {
              finishAuth(id, nativeResultUrl(result), documentId);
            }
            return;
          }
          await openExternalUrl(url);
        } catch (error) {
          componentAnalytics.logAuthenticatedWebViewError(
            id,
            error instanceof Error ? error : new Error(String(error))
          );
          finishAuth(id, null, documentId, true);
        }
        return;
      }
      if (message.type === 'openFinancialConnections') {
        if (!isRecord(message.data)) {
          return;
        }
        const { clientSecret, id, connectedAccountId } = message.data;
        if (typeof id !== 'string') {
          return;
        }
        const postFinancialConnections = (value: FinancialConnectionsReply) => {
          reply(
            `window.callSetterWithSerializableValue(${JSON.stringify({
              setter: 'setCollectMobileFinancialConnectionsResult',
              value,
            })});`,
            documentId
          );
        };
        if (typeof clientSecret !== 'string' || clientSecret.length === 0) {
          postFinancialConnections(
            financialConnectionsReply(id, {
              error: {
                code: 'InvalidClientSecret',
                message: 'Invalid or missing clientSecret parameter',
              },
            })
          );
          return;
        }
        if (
          connectedAccountId != null &&
          typeof connectedAccountId !== 'string'
        ) {
          postFinancialConnections(
            financialConnectionsReply(id, {
              error: {
                code: 'InvalidConnectedAccountId',
                message: 'Invalid connectedAccountId parameter',
              },
            })
          );
          return;
        }
        if (pendingFinancialConnections.current) {
          postFinancialConnections(
            financialConnectionsReply(id, {
              error: {
                code: 'AlreadyInProgress',
                message: 'Financial Connections flow already in progress',
              },
            })
          );
          return;
        }
        pendingFinancialConnections.current = id;
        try {
          const collect = loadCollectBankAccountToken();
          const params =
            typeof connectedAccountId === 'string'
              ? { connectedAccountId }
              : undefined;
          const result: CollectBankAccountTokenResult = await collect(
            connect.getClient(),
            clientSecret,
            params
          );
          if (!result.session) {
            postFinancialConnections(
              financialConnectionsReply(id, {
                error: {
                  code: 'UnexpectedError',
                  message: 'Financial Connections completed without a session',
                },
              })
            );
            return;
          }
          postFinancialConnections(
            financialConnectionsReply(id, {
              session: result.session,
              token: result.token
                ? toStripeJsBankAccountToken(result.token)
                : null,
            })
          );
        } catch (error) {
          if (isCanceled(error)) {
            postFinancialConnections(financialConnectionsReply(id, {}));
          } else {
            postFinancialConnections(
              financialConnectionsReply(id, {
                error: financialConnectionsFailure(error),
              })
            );
          }
        } finally {
          pendingFinancialConnections.current = null;
        }
        return;
      }
      if (message.type === 'callSupplementalFunction') {
        // message.data is of type {[key]: {functionName: string; args: unknown[]; invocationId: string;}}
      }
      if (message.type === 'componentHeightChanged') {
        if (!inline) {
          return;
        }
        const height = parseComponentHeightChanged(message.data);
        if (height === undefined || height === lastContentHeight.current) {
          return;
        }
        lastContentHeight.current = height;
        onContentHeightChange?.(height);
        setContentHeight(height);
        return;
      }
      if (message.type === 'sheetChanged') {
        if (!inline) {
          return;
        }
        const sheet = parseSheetChanged(message.data);
        const host = hostRef.current;
        if (!sheet || !host) {
          return;
        }
        loadInlineHost().Commands.sheetChanged(
          host,
          sheet.sheetId,
          sheet.height,
          sheet.dismissible
        );
        return;
      }
      if (message.type === 'onSetterFunctionCalled') {
        const data = message.data as {
          setter?: unknown;
          value?: unknown;
        } | null;
        const setter = typeof data?.setter === 'string' ? data.setter : '';
        if (setter === 'setOnLoaderStart') {
          onLoaderStart?.(data?.value as LoaderStart);
          return;
        }
        if (setter === 'setOnLoadError') {
          onLoadError?.(data?.value as LoadError);
          return;
        }
        const name = callbackName(setter);
        const fn =
          callbacks &&
          name !== null &&
          Object.prototype.hasOwnProperty.call(callbacks, name)
            ? callbacks[name as keyof ConnectCallbacks]
            : undefined;
        if (typeof fn === 'function') {
          fn(data?.value);
        } else if (setter) {
          componentAnalytics.logUnrecognizedSetter(setter);
        }
      }
    },
    [
      bridgeToken,
      callbacks,
      component,
      componentAnalytics,
      connect,
      finishAuth,
      inline,
      onContentHeightChange,
      onLoadError,
      onLoaderStart,
      onPageDidLoad,
      reply,
    ]
  );
  const reportInlineUnavailable = useCallback(() => {
    setInlineHostState('failed');
    onLoadError?.({
      elementTagName: `stripe-connect-${component}`,
      error: {
        type: 'render_error',
        message:
          'Native sheets are unavailable, so this component cannot load inline.',
      },
    });
  }, [component, onLoadError]);

  useEffect(() => {
    if (!isInlineHostRegistered && inlineHostState === 'pending') {
      reportInlineUnavailable();
    }
  }, [isInlineHostRegistered, inlineHostState, reportInlineUnavailable]);

  const onInlineHostAttach = useCallback(
    (event: { nativeEvent: { attached: boolean } }) => {
      if (inlineHostState !== 'pending') {
        return;
      }
      if (event.nativeEvent.attached) {
        setInlineHostState('attached');
      } else {
        reportInlineUnavailable();
      }
    },
    [inlineHostState, reportInlineUnavailable]
  );

  const onInlineHostOpenUrl = useCallback(
    (event: { nativeEvent: { url: string } }) => {
      openExternalUrl(event.nativeEvent.url);
    },
    []
  );

  const onInlineLoadStart = useCallback(() => {
    const host = hostRef.current;
    if (!host) {
      return;
    }
    loadInlineHost().Commands.resetSheets(host);
  }, []);

  const loadsComponentPage = !inline || inlineHostState === 'attached';
  const source = useMemo(
    () => (loadsComponentPage ? { uri: pageUrl } : { html: '' }),
    [loadsComponentPage, pageUrl]
  );
  const shareCsv = useCallback((url: string) => {
    const native = loadConnectAuthNative();
    if (!native) {
      return;
    }
    native
      .downloadAndShareFile(url, null)
      .then((result) => {
        if (!result.success) {
          console.warn('CSV export share failed:', result.error);
        }
      })
      .catch((error) => {
        console.warn('CSV export share failed:', error);
      });
  }, []);
  const onShouldStartLoadWithRequest = useCallback(
    (request: {
      url: string;
      navigationType?: string;
      isTopFrame?: boolean;
      mainDocumentURL?: string;
    }) => {
      const decision = decideNavigation(request, pageUrl);
      if (decision === 'share') {
        shareCsv(request.url);
        return false;
      }
      if (decision === 'allow') {
        return true;
      }
      if (decision === 'external') {
        openExternalUrl(request.url);
      }
      return false;
    },
    [pageUrl, shareCsv]
  );
  const onOpenWindow = useCallback(
    (event: { nativeEvent: { targetUrl: string } }) => {
      if (isCsvExportUrl(event.nativeEvent.targetUrl)) {
        shareCsv(event.nativeEvent.targetUrl);
        return;
      }
      openExternalUrl(event.nativeEvent.targetUrl);
    },
    [shareCsv]
  );
  const onLayout = useCallback(() => {
    if (hasBeenViewed.current) {
      return;
    }
    hasBeenViewed.current = true;
    componentAnalytics.logComponentViewed();
  }, [componentAnalytics]);

  const WebView = loadWebView();
  const webView = (
    <WebView
      ref={ref as never}
      style={
        inline
          ? [
              embeddedStyles.inlineWebView,
              { height: Math.max(1, contentHeight) },
            ]
          : style
      }
      source={source}
      userAgent={CONNECT_USER_AGENT}
      injectedJavaScriptBeforeContentLoaded={injectedScript}
      injectedJavaScriptBeforeContentLoadedForMainFrameOnly
      startInLoadingState
      renderLoading={() => (
        <View style={embeddedStyles.fill}>
          <ActivityIndicator color={textColor} />
        </View>
      )}
      mediaCapturePermissionGrantType="grantIfSameHostElsePrompt"
      allowsInlineMediaPlayback
      mediaPlaybackRequiresUserAction={false}
      onMessage={onMessage}
      onShouldStartLoadWithRequest={onShouldStartLoadWithRequest}
      onOpenWindow={onOpenWindow}
      onLayout={onLayout}
      originWhitelist={['*']}
      {...(inline
        ? {
            javaScriptCanOpenWindowsAutomatically: true,
            scrollEnabled: false,
            onLoadStart:
              Platform.OS === 'android' ? onInlineLoadStart : undefined,
          }
        : {})}
    />
  );

  if (!inline) {
    return webView;
  }
  if (!isInlineHostRegistered) {
    return null;
  }

  const InlineHost = loadInlineHost().default;
  return (
    <InlineHost
      ref={hostRef}
      style={[style, embeddedStyles.inlineContainer, { height: contentHeight }]}
      connectJsOrigin={CONNECT_JS_ORIGIN}
      scriptsRevision={scriptsRevision(injectedScript)}
      sheetBackgroundColor={
        connect.appearance?.variables?.colorBackground || '#FFFFFF'
      }
      onAttach={onInlineHostAttach}
      onOpenUrl={onInlineHostOpenUrl}
    >
      {webView}
    </InlineHost>
  );
}

export const embeddedStyles = StyleSheet.create({
  fill: {
    flex: 1,
  },
  inlineContainer: {
    flexGrow: 0,
    flexShrink: 0,
    overflow: 'hidden',
  },
  inlineWebView: {
    backgroundColor: 'transparent',
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
});
