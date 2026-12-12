import { withIssuingPlugin } from '../plugin/withIssuing';

// The root Jest config maps every package.json import to the root manifest.
jest.mock('../package.json', () => {
  const fs = jest.requireActual('fs');
  const path = jest.requireActual('path');
  return JSON.parse(
    fs.readFileSync(path.join(__dirname, '../package.json'), 'utf8')
  );
});

const issuingPlugin = require('../app.plugin.js');
const pkg = require('../package.json');

type ExpoConfig = Parameters<typeof withIssuingPlugin>[0];

function config(): ExpoConfig {
  return {
    name: 'StripeTest',
    slug: 'stripe-test',
    plugins: [['expo-build-properties', { ios: { deploymentTarget: '16.4' } }]],
    ios: {
      entitlements: { 'com.apple.developer.payment-pass-provisioning': true },
    },
    android: { package: 'com.stripe.test', permissions: ['NFC'] },
  };
}

describe('issuing Expo plugin', () => {
  it('returns the config unchanged', () => {
    expect(withIssuingPlugin(config())).toEqual(config());
  });

  it('applies once through app.plugin.js without changing native settings', () => {
    const once = issuingPlugin(config());
    const twice = issuingPlugin(once);
    const { _internal, ...rest } = twice;
    expect(rest).toEqual(config());
    expect(Object.keys(_internal.pluginHistory)).toEqual([
      '@stripe/react-native-issuing',
    ]);
    expect(_internal.pluginHistory['@stripe/react-native-issuing']).toEqual({
      name: '@stripe/react-native-issuing',
      version: pkg.version,
    });
  });
});
