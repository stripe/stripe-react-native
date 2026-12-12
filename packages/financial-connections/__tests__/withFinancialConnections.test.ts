import financialConnectionsPlugin, {
  withFinancialConnectionsPlugin,
} from '../plugin/withFinancialConnections';

type Config = Parameters<typeof withFinancialConnectionsPlugin>[0];

function appConfig(): Config {
  return {
    name: 'StripeTest',
    slug: 'stripe-test',
    plugins: [['expo-build-properties', { ios: { deploymentTarget: '16.4' } }]],
    ios: { deploymentTarget: '16.4', infoPlist: { CFBundleURLTypes: [] } },
    android: { package: 'com.stripe.test', permissions: [] },
  } as Config;
}

describe('financial connections Expo plugin', () => {
  it('is a placeholder that returns the app config unchanged', () => {
    expect(withFinancialConnectionsPlugin(appConfig())).toEqual(appConfig());
  });

  it('leaves the config unchanged through the run-once export', () => {
    const result: Config & { _internal?: unknown } = {
      ...financialConnectionsPlugin(appConfig()),
    };
    delete result._internal;
    expect(result).toEqual(appConfig());
  });
});
