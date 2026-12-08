import fs from 'fs';
import path from 'path';
import { withConnectPlugin } from '../plugin/withConnect';

describe('connect Expo plugin', () => {
  it('keeps the iOS deployment target from the Expo SDK plugin', () => {
    const buildProperties: [string, { ios: { deploymentTarget: string } }] = [
      'expo-build-properties',
      { ios: { deploymentTarget: '16.4' } },
    ];
    const input = {
      name: 'StripeTest',
      slug: 'stripe-test',
      plugins: [buildProperties],
      ios: { deploymentTarget: '16.4' },
    };
    const result = withConnectPlugin(
      input as Parameters<typeof withConnectPlugin>[0]
    );
    const ios = result.ios as { deploymentTarget?: string } | undefined;
    expect(ios?.deploymentTarget).toBe('16.4');
    expect(result.plugins).toEqual([buildProperties]);
    const source = fs.readFileSync(
      path.join(__dirname, '../plugin/withConnect.js'),
      'utf8'
    );
    expect(source).not.toContain('deploymentTarget');
    expect(source).not.toContain('enableGooglePay');
    expect(source).not.toContain('merchantIdentifier');
    expect(source).not.toContain('StripePaymentSheet');
  });
});
