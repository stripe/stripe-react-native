import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import {
  Linking,
  StyleSheet,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { WebView } from 'react-native-webview';
import type { WebViewMessageEvent } from 'react-native-webview';

import {
  buildInjectedObjectScript,
  callbackName,
  connectPageUrl,
  CONNECT_USER_AGENT,
  deliverToWrapper,
  isHttpsUrl,
  openExternalUrl,
  setterScript,
  shouldLoadInWebView,
  updateInstanceScript,
  withDefaultFontFamily,
} from './connectPage';
import { useConnectContext } from './context';
import type { LoadError, LoaderStart } from './types';

type ConnectCallbacks = {
  onExit?: (value?: unknown) => void;
  onStepChange?: (value?: unknown) => void;
  onClose?: (value?: unknown) => void;
  onCloseWebView?: (value?: unknown) => void;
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

export function EmbeddedComponent({
  component,
  componentProps,
  callbacks,
  onLoaderStart,
  onLoadError,
  onPageDidLoad,
  style,
}: {
  component: string;
  componentProps: Record<string, unknown>;
  callbacks?: ConnectCallbacks;
  onLoaderStart?: (event: LoaderStart) => void;
  onLoadError?: (event: LoadError) => void;
  onPageDidLoad?: () => void;
  style?: StyleProp<ViewStyle>;
}): React.ReactElement {
  const connect = useConnectContext();
  const ref = useRef<React.ElementRef<typeof WebView>>(null);
  const pendingAuthId = useRef<string | null>(null);
  const pageUrl = useMemo(
    () => connectPageUrl(component, connect.publishableKey),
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
    }),
    [connect.appearance, connect.locale, connect.fonts, componentProps]
  );
  const injectedScript = useMemo(
    () => buildInjectedObjectScript(injectedObject),
    [injectedObject]
  );

  useEffect(() => {
    const subscription = Linking.addEventListener('url', (event) => {
      const id = pendingAuthId.current;
      if (!id) {
        return;
      }
      pendingAuthId.current = null;
      ref.current?.injectJavaScript(
        deliverToWrapper(
          `window.returnedFromAuthenticatedWebView(${JSON.stringify({
            id,
            url: event.url,
          })});`
        )
      );
    });
    return () => subscription.remove();
  }, []);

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
      let message: ConnectMessage;
      try {
        message = JSON.parse(event.nativeEvent.data) as ConnectMessage;
      } catch {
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
        ref.current?.injectJavaScript(
          deliverToWrapper(
            `window.clientSecretDeferred.resolve(${JSON.stringify(clientSecret)});`
          )
        );
        return;
      }
      if (message.type === 'pageDidLoad') {
        onPageDidLoad?.();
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
        pendingAuthId.current = id;
        return openExternalUrl(url);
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
        const fn = name
          ? callbacks?.[name as keyof ConnectCallbacks]
          : undefined;
        fn?.(data?.value);
      }
    },
    [callbacks, component, connect, onLoadError, onLoaderStart, onPageDidLoad]
  );
  const source = useMemo(() => ({ uri: pageUrl }), [pageUrl]);
  const onShouldStartLoadWithRequest = useCallback(
    (request: { url: string }) => {
      if (shouldLoadInWebView(request.url, pageUrl)) {
        return true;
      }
      openExternalUrl(request.url);
      return false;
    },
    [pageUrl]
  );
  const onOpenWindow = useCallback(
    (event: { nativeEvent: { targetUrl: string } }) => {
      openExternalUrl(event.nativeEvent.targetUrl);
    },
    []
  );

  return (
    <WebView
      ref={ref}
      style={style}
      source={source}
      userAgent={CONNECT_USER_AGENT}
      // A WebView reload must initialize Connect.js with the current appearance, locale, fonts, and component props.
      injectedJavaScriptBeforeContentLoaded={injectedScript}
      onMessage={onMessage}
      onShouldStartLoadWithRequest={onShouldStartLoadWithRequest}
      onOpenWindow={onOpenWindow}
      originWhitelist={['*']}
    />
  );
}

export const embeddedStyles = StyleSheet.create({
  fill: {
    flex: 1,
  },
});
