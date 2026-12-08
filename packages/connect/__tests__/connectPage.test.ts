import { Linking } from 'react-native';
import vm from 'vm';
import packageJson from '../package.json';

import {
  CONNECT_JS_ORIGIN,
  WRAPPER_PATH,
  buildInjectedObjectScript,
  callbackName,
  connectPageUrl,
  connectUserAgent,
  deliverToWrapper,
  isAllowedStripeHost,
  isHttpsUrl,
  openExternalUrl,
  setterScript,
  shouldLoadInWebView,
  updateInstanceScript,
  withDefaultFontFamily,
} from '../src/connectPage';

describe('connect page', () => {
  const openURL = jest.fn(() => Promise.resolve());

  beforeEach(() => {
    openURL.mockReset();
    openURL.mockImplementation(() => Promise.resolve());
    jest.spyOn(Linking, 'openURL').mockImplementation(openURL);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('builds a Connect.js wrapper URL for the component and publishable key', () => {
    expect(connectPageUrl('payments', 'pk_test_a b')).toBe(
      `${CONNECT_JS_ORIGIN}${WRAPPER_PATH}#component=payments&publicKey=pk_test_a%20b`
    );
  });

  it('names the user agent for iOS, Android, and other platforms', () => {
    const sdk = `stripe-react_native/${packageJson.version}`;
    expect(connectUserAgent('ios', '17.0')).toBe(
      `iPhone - Stripe ReactNative SDK ios/17.0 - ${sdk}`
    );
    expect(connectUserAgent('android', 34)).toBe(
      `Android - Stripe ReactNative SDK android/34 - ${sdk}`
    );
    expect(connectUserAgent('windows', '1')).toBe(
      `Mobile - Stripe ReactNative SDK windows/1 - ${sdk}`
    );
  });

  it('keeps a chosen font and fills the default when fontFamily is absent', () => {
    const custom = {
      variables: { fontFamily: 'Georgia', colorPrimary: '#111111' },
    };
    expect(withDefaultFontFamily(custom)).toBe(custom);
    expect(withDefaultFontFamily(undefined).variables?.fontFamily).toContain(
      'system-ui'
    );
    expect(
      withDefaultFontFamily({ variables: { colorPrimary: '#635BFF' } })
        .variables
    ).toMatchObject({
      colorPrimary: '#635BFF',
      fontFamily: expect.stringContaining('system-ui'),
    });
  });

  it('serves injected JSON as a string literal, including backticks', () => {
    const payload = { note: 'a`b${c}\\"d' };
    const window: {
      ReactNativeWebView?: { injectedObjectJson?: () => string };
    } = {};
    vm.runInNewContext(buildInjectedObjectScript(payload), { window });
    expect(window.ReactNativeWebView?.injectedObjectJson?.()).toBe(
      JSON.stringify(payload)
    );
    vm.runInNewContext(buildInjectedObjectScript({ note: 'second' }), {
      window,
    });
    const read = window.ReactNativeWebView?.injectedObjectJson;
    expect(read).toEqual(expect.any(Function));
    expect(JSON.parse(read ? read() : '{}').note).toBe('a`b${c}\\"d');
  });

  it('runs a wrapper payload only on the Connect.js document', () => {
    const script = deliverToWrapper(
      'globalThis.hit = (globalThis.hit || 0) + 1;'
    );
    const evil = {
      window: {
        location: { origin: 'https://evil.example', pathname: WRAPPER_PATH },
      },
      globalThis: {} as { hit?: number },
    };
    vm.runInNewContext(script, evil);
    expect(evil.globalThis.hit).toBeUndefined();

    const wrongPath = {
      window: {
        location: { origin: CONNECT_JS_ORIGIN, pathname: '/other' },
      },
      globalThis: {} as { hit?: number },
    };
    vm.runInNewContext(script, wrongPath);
    expect(wrongPath.globalThis.hit).toBeUndefined();

    const page = {
      window: {
        location: { origin: CONNECT_JS_ORIGIN, pathname: WRAPPER_PATH },
      },
      globalThis: {} as { hit?: number },
    };
    vm.runInNewContext(script, page);
    expect(page.globalThis.hit).toBe(1);
  });

  it('serializes appearance updates and setter calls for the wrapper', () => {
    const updated = updateInstanceScript(
      { variables: { colorPrimary: '#635BFF' } },
      'fr'
    );
    expect(updated).toContain('"colorPrimary":"#635BFF"');
    expect(updated).toContain('"locale":"fr"');
    expect(updated).toContain('system-ui');
    const after = new Date('2024-01-01T00:00:00.000Z');
    expect(
      setterScript('setDefaultFilters', {
        date: { after },
        status: ['successful'],
      })
    ).toContain('2024-01-01T00:00:00.000Z');
  });

  it('allows only the Connect.js https hosts', () => {
    expect(isAllowedStripeHost('not a url')).toBe(false);
    expect(
      isAllowedStripeHost(
        'http://connect-js.stripe.com/v1.0/react_native_webview.html'
      )
    ).toBe(false);
    expect(
      isAllowedStripeHost('https://connect-js.stripe.com.evil.com/phish')
    ).toBe(false);
    expect(isAllowedStripeHost('https://connect-js.stripe.com')).toBe(true);
    expect(isAllowedStripeHost('https://CONNECT.STRIPE.COM/session')).toBe(
      true
    );
    expect(isAllowedStripeHost('https://verify.stripe.com:443/start')).toBe(
      true
    );
  });

  it('loads the current wrapper document and other Stripe hosts in the WebView', () => {
    const page = connectPageUrl('payouts', 'pk_test_123');
    expect(shouldLoadInWebView(page, page)).toBe(true);
    expect(shouldLoadInWebView('https://verify.stripe.com/start', page)).toBe(
      true
    );
    expect(shouldLoadInWebView('https://example.com/out', page)).toBe(false);
  });

  it('accepts https URLs for authenticated verification', () => {
    expect(isHttpsUrl('https://verify.stripe.com/start')).toBe(true);
    expect(isHttpsUrl('http://verify.stripe.com/start')).toBe(false);
    expect(isHttpsUrl('not a url')).toBe(false);
  });

  it('maps Connect.js setters onto callback names', () => {
    expect(callbackName('setOnExit')).toBe('onExit');
    expect(callbackName('set')).toBeNull();
    expect(callbackName('onExit')).toBeNull();
  });

  it('opens https, mailto, and tel outside the WebView', async () => {
    openExternalUrl('HTTPS://example.com/docs');
    openExternalUrl('mailto:support@example.com');
    openExternalUrl('tel:555');
    await Promise.resolve();
    expect(openURL).toHaveBeenCalledWith('HTTPS://example.com/docs');
    expect(openURL).toHaveBeenCalledWith('mailto:support@example.com');
    expect(openURL).toHaveBeenCalledWith('tel:555');
  });

  it('does not open the wrapper URL, http, or script URLs', async () => {
    openExternalUrl(
      `${CONNECT_JS_ORIGIN}${WRAPPER_PATH}#publicKey=pk_test_123`
    );
    openExternalUrl('http://example.com/plain');
    openExternalUrl('custom:payload');
    openExternalUrl('relative');
    await Promise.resolve();
    expect(openURL).not.toHaveBeenCalled();
  });

  it('swallows a rejected system open', async () => {
    openURL.mockImplementation(() => Promise.reject(new Error('no handler')));
    await expect(
      openExternalUrl('https://example.com/docs')
    ).resolves.toBeUndefined();
    expect(openURL).toHaveBeenCalledWith('https://example.com/docs');
  });
});
