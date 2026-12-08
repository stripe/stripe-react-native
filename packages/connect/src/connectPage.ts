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
  const hash = [
    `component=${encodeURIComponent(component)}`,
    `publicKey=${encodeURIComponent(publishableKey)}`,
  ].join('&');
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

// react-native-webview's injectedJavaScriptObject embeds JSON in a template
// literal, so a backtick or ${ in a value runs as script. This string literal
// is the value Connect.js reads from injectedObjectJson().
export function buildInjectedObjectScript(injectedObject: object): string {
  const jsonLiteral = JSON.stringify(JSON.stringify(injectedObject));
  return `
    (function() {
      var json = ${jsonLiteral};
      var bridge = (window.ReactNativeWebView = window.ReactNativeWebView || {});
      try {
        Object.defineProperty(bridge, 'injectedObjectJson', {
          value: function() { return json; },
          writable: false,
          configurable: false,
          enumerable: true,
        });
      } catch (e) {}
    })();
    true;
  `;
}

export function deliverToWrapper(payload: string): string {
  return `
    (function() {
      if (
        window.location.origin === ${JSON.stringify(CONNECT_JS_ORIGIN)} &&
        window.location.pathname === ${JSON.stringify(WRAPPER_PATH)}
      ) {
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
