jest.mock('react-native-webview', () => ({
  WebView: () => null,
}));

import fs from 'fs';
import path from 'path';
import * as connect from '../src';

describe('@stripe/react-native-connect public API', () => {
  it('exports the embedded components and not the old instance API', () => {
    expect(Object.keys(connect).sort()).toEqual(
      [
        'AccountOnboarding',
        'NavigationBar',
        'PaymentDetails',
        'Payments',
        'Payouts',
        'StripeConnectProvider',
      ].sort()
    );
    expect('createConnectInstance' in connect).toBe(false);
    expect('loadConnectAndInitialize' in connect).toBe(false);
    expect('ConnectComponentsProvider' in connect).toBe(false);
    const declarations = fs.readFileSync(
      path.join(__dirname, '../types/index.d.ts'),
      'utf8'
    );
    for (const name of Object.keys(connect)) {
      expect(declarations).toContain(name);
    }
  });
});
