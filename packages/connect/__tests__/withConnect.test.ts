import type { ExportedConfig } from '@expo/config-plugins';

import connectPlugin, { withConnectPlugin } from '../plugin/withConnect';

type PluginConfig = Parameters<typeof withConnectPlugin>[0];

const buildProperties: [string, { ios: { deploymentTarget: string } }] = [
  'expo-build-properties',
  { ios: { deploymentTarget: '16.4' } },
];

function appConfig(): PluginConfig {
  return {
    name: 'StripeTest',
    slug: 'stripe-test',
    plugins: [buildProperties],
    ios: {
      deploymentTarget: '16.4',
      infoPlist: { CFBundleURLTypes: [{ CFBundleURLSchemes: ['myapp'] }] },
    },
    android: { package: 'com.example.stripetest' },
  } as PluginConfig;
}

describe('connect Expo plugin', () => {
  it('leaves the app config unchanged and registers no native mods', () => {
    const result = withConnectPlugin(appConfig()) as ExportedConfig;

    expect(result).toEqual(appConfig());
    expect(result.mods).toBeUndefined();
  });

  it('adds no stripe-connect URL scheme or interceptor activity', () => {
    const result = connectPlugin(appConfig()) as ExportedConfig;

    expect(result.mods).toBeUndefined();
    expect(result.ios).toEqual(appConfig().ios);
    expect(result.android).toEqual(appConfig().android);
    expect(result.plugins).toEqual([buildProperties]);
  });
});
