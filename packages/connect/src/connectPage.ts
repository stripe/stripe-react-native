import { Linking, Platform } from 'react-native';

import packageJson from '../package.json';
import type { AppearanceOptions } from './types';

export const CONNECT_JS_ORIGIN = 'https://connect-js.stripe.com';
export const WRAPPER_PATH = '/v1.0/react_native_webview.html';

const STRIPE_HOSTS = [
  'connect-js.stripe.com',
  'connect.stripe.com',
  'verify.stripe.com',
];

const DEFAULT_FONT =
  "-apple-system, 'system-ui', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif, 'Apple Color Emoji', 'Segoe UI Emoji', 'Segoe UI Symbol'";

const EXTERNAL_PROTOCOLS = ['https:', 'mailto:', 'tel:'];

export function connectPageUrl(
  component: string,
  publishableKey: string
): string {
  const pairs: Array<[string, string]> = [
    ['component', component],
    ['publicKey', publishableKey],
  ];
  const hash = pairs
    .map(
      ([key, value]) =>
        `${encodeURIComponent(key)}=${encodeURIComponent(value)}`
    )
    .join('&');
  return `${CONNECT_JS_ORIGIN}${WRAPPER_PATH}#${hash}`;
}

export function connectUserAgent(
  os: string = Platform.OS,
  version: string | number = Platform.Version
): string {
  const platformPrefix =
    os === 'ios' ? 'iPhone' : os === 'android' ? 'Android' : 'Mobile';
  return [
    platformPrefix,
    `Stripe ReactNative SDK ${os}/${String(version)}`,
    `stripe-react_native/${packageJson.version}`,
  ].join(' - ');
}

export const CONNECT_USER_AGENT = connectUserAgent();

export function withDefaultFontFamily(
  appearance: AppearanceOptions | undefined
): AppearanceOptions {
  if (appearance?.variables?.fontFamily) {
    return appearance;
  }
  return {
    ...appearance,
    variables: {
      ...appearance?.variables,
      fontFamily: DEFAULT_FONT,
    },
  };
}

export type BridgeAuth = {
  token: string;
  origin: string;
  path: string;
  url: string;
};

function wrapperDocumentCondition(origin: string, path: string): string {
  return `window.location.origin === ${JSON.stringify(origin)} && window.location.pathname === ${JSON.stringify(path)}`;
}

// Replaces window.ReactNativeWebView only in the top-level wrapper document.
// Other frames keep the default bridge, and Android does not receive a
// JavascriptInterface for them. Outgoing messages carry the page token and
// document id. The JSON is a string literal so a backtick or ${ cannot run.
export function buildInjectedObjectScript(
  injectedObject: object,
  auth: BridgeAuth
): string {
  const jsonLiteral = JSON.stringify(JSON.stringify(injectedObject));
  return `
    (function() {
      var json = ${jsonLiteral};
      try {
        if (
          window.top === window &&
          ${wrapperDocumentCondition(auth.origin, auth.path)} &&
          window.location.href === ${JSON.stringify(auth.url)}
        ) {
          var token = ${JSON.stringify(auth.token)};
          var documentId = Math.random().toString(36).slice(2) + Date.now().toString(36);
          var original = window.ReactNativeWebView;
          var replacement = Object.freeze({
            documentId: documentId,
            postMessage: function(data) {
              original.postMessage(
                JSON.stringify({ token: token, documentId: documentId, message: String(data) })
              );
            },
            injectedObjectJson: function() { return json; },
          });
          Object.defineProperty(window, 'ReactNativeWebView', {
            value: replacement,
            writable: false,
            configurable: false,
            enumerable: true,
          });
        }
      } catch (e) {}
    })();
    true;
  `;
}

export function deliverToWrapper(payload: string, documentId?: string): string {
  const documentCheck =
    documentId === undefined
      ? ''
      : ` && window.ReactNativeWebView && window.ReactNativeWebView.documentId === ${JSON.stringify(documentId)}`;
  return `
    (function() {
      if (${wrapperDocumentCondition(CONNECT_JS_ORIGIN, WRAPPER_PATH)}${documentCheck}) {
        ${payload}
      }
      true;
    })();
  `;
}

export function updateInstanceScript(
  appearance: AppearanceOptions | undefined,
  locale: string | undefined
): string {
  return deliverToWrapper(
    `window.updateConnectInstance(${JSON.stringify({
      appearance: withDefaultFontFamily(appearance),
      locale,
    })});`
  );
}

export function setterScript(setter: string, value: unknown): string {
  return deliverToWrapper(
    `window.callSetterWithSerializableValue(${JSON.stringify({
      setter,
      value,
    })});`
  );
}

export function isAllowedStripeHost(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') {
    return false;
  }
  return STRIPE_HOSTS.includes(parsed.hostname.toLowerCase());
}

export function shouldLoadInWebView(url: string, pageUrl: string): boolean {
  return url === pageUrl || isAllowedStripeHost(url);
}

const CSV_EXPORT_HOST_PATTERN =
  /^https:\/\/(?:stripe-data-exports\.com|(?:[a-z0-9-]+\.)+stripe-data-exports\.com|stripe-data-exports\.s3\.amazonaws\.com)(?::\d+)?(?:[/?#]|$)/i;

export function isCsvExportUrl(url: string): boolean {
  return CSV_EXPORT_HOST_PATTERN.test(url);
}

export type NavigationRequest = {
  url: string;
  navigationType?: string;
  isTopFrame?: boolean;
  mainDocumentURL?: string;
};

export type NavigationDecision = 'allow' | 'external' | 'share' | 'block';

// iOS reports subframe loads here. A subframe that is not a user click
// (about:blank, blob:, data:, https iframes) stays in the WebView. Top-level
// navigations keep the Stripe host allowlist.
export function decideNavigation(
  request: NavigationRequest,
  pageUrl: string,
  os: string = Platform.OS
): NavigationDecision {
  if (isCsvExportUrl(request.url)) {
    return 'share';
  }
  if (os === 'ios') {
    const isMainFrame = request.isTopFrame === true || !request.mainDocumentURL;
    if (!isMainFrame && request.navigationType !== 'click') {
      if (
        request.url.startsWith('https:') ||
        request.url.startsWith('about:') ||
        request.url.startsWith('blob:') ||
        request.url.startsWith('data:')
      ) {
        return 'allow';
      }
      return 'block';
    }
  }
  return shouldLoadInWebView(request.url, pageUrl) ? 'allow' : 'external';
}

export function isHttpsUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  return parsed.protocol === 'https:';
}

export function callbackName(setter: string): string | null {
  if (!setter.startsWith('set') || setter.length < 4) {
    return null;
  }
  return setter.charAt(3).toLowerCase() + setter.slice(4);
}

// The wrapper fragment carries the publishable key, so it stays inside the
// WebView. Other https, mailto, and tel links open in the system handler.
export function openExternalUrl(url: string): Promise<void> {
  if (url.includes(WRAPPER_PATH)) {
    return Promise.resolve();
  }
  const match = /^([a-z][a-z0-9+.-]*):/i.exec(url);
  const scheme = match?.[1];
  const protocol = scheme ? `${scheme.toLowerCase()}:` : '';
  if (!EXTERNAL_PROTOCOLS.includes(protocol)) {
    return Promise.resolve();
  }
  return Linking.openURL(url).catch(() => undefined);
}
