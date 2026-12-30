import { AndroidConfig, type ExportedConfig } from '@expo/config-plugins';
import fs from 'fs';
import path from 'path';

import {
  setApplePayEntitlement,
  setGooglePayMetaData,
  withPaymentsPlugin,
} from '../plugin/withPayments';

const { getMainApplicationOrThrow, readAndroidManifestAsync } =
  AndroidConfig.Manifest;

const sampleManifestPath = path.resolve(
  __dirname,
  '../../../src/plugin/__tests__/fixtures/sample-AndroidManifest.xml'
);

describe('payments Expo plugin', () => {
  it('adds one Apple Pay merchant and does not duplicate it', () => {
    expect(setApplePayEntitlement('merchant.com.example', {})).toEqual({
      'com.apple.developer.in-app-payments': ['merchant.com.example'],
    });

    expect(
      setApplePayEntitlement('merchant.com.example', {
        'com.apple.developer.in-app-payments': ['merchant.com.example'],
      })
    ).toEqual({
      'com.apple.developer.in-app-payments': ['merchant.com.example'],
    });
  });

  it('appends each distinct merchant identifier', () => {
    expect(
      setApplePayEntitlement(
        ['merchant.com.example', 'merchant.com.other', 'merchant.com.example'],
        {
          'com.apple.developer.in-app-payments': ['merchant.com.existing'],
        }
      )
    ).toEqual({
      'com.apple.developer.in-app-payments': [
        'merchant.com.existing',
        'merchant.com.example',
        'merchant.com.other',
      ],
    });
  });

  it('leaves entitlements unchanged when no merchant identifier is provided', () => {
    expect(setApplePayEntitlement('', {})).toEqual({});
    expect(setApplePayEntitlement([], {})).toEqual({});
    expect(setApplePayEntitlement(undefined, { other: true })).toEqual({
      other: true,
    });
  });

  it('sets Google Pay metadata and removes it when disabled', async () => {
    let manifest = await readAndroidManifestAsync(sampleManifestPath);
    manifest = setGooglePayMetaData(true, manifest);
    let meta = getMainApplicationOrThrow(manifest)['meta-data'] ?? [];
    const googlePay = meta.filter(
      (item) =>
        item.$['android:name'] === 'com.google.android.gms.wallet.api.enabled'
    );
    expect(googlePay).toHaveLength(1);
    expect(googlePay[0]?.$['android:value']).toBe('true');

    manifest = setGooglePayMetaData(false, manifest);
    meta = getMainApplicationOrThrow(manifest)['meta-data'] ?? [];
    expect(
      meta.filter(
        (item) =>
          item.$['android:name'] === 'com.google.android.gms.wallet.api.enabled'
      )
    ).toEqual([]);
  });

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
    const result = withPaymentsPlugin(
      input as Parameters<typeof withPaymentsPlugin>[0],
      {
        merchantIdentifier: 'merchant.com.example',
        enableGooglePay: true,
      }
    );
    expect((result as typeof input).ios.deploymentTarget).toBe('16.4');
    expect(result.plugins).toEqual([buildProperties]);
    const source = fs.readFileSync(
      path.join(__dirname, '../plugin/withPayments.js'),
      'utf8'
    );
    expect(source).not.toContain('deploymentTarget');
    expect(source).not.toContain('includeOnramp');
    expect(source).not.toContain('disableSPM');
  });

  it('omits Google Pay metadata when enableGooglePay is not set', async () => {
    const seeded = setGooglePayMetaData(
      true,
      await readAndroidManifestAsync(sampleManifestPath)
    );
    const config = withPaymentsPlugin(
      {
        name: 'StripeTest',
        slug: 'stripe-test',
      },
      {}
    ) as ExportedConfig;
    const manifestMod = config.mods?.android?.manifest;
    if (!manifestMod) {
      throw new Error(
        'withPaymentsPlugin did not register an Android manifest mod'
      );
    }
    const evaluated = await manifestMod({
      ...config,
      modRequest: { platform: 'android' },
      modResults: seeded,
    } as Parameters<typeof manifestMod>[0]);
    const meta =
      getMainApplicationOrThrow(evaluated.modResults)['meta-data'] ?? [];
    expect(
      meta.filter(
        (item) =>
          item.$['android:name'] === 'com.google.android.gms.wallet.api.enabled'
      )
    ).toEqual([]);
  });
});
