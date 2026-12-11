import type { AndroidConfig, ConfigPlugin } from '@expo/config-plugins';

export type PaymentsPluginProps = {
  merchantIdentifier?: string | string[];
  enableGooglePay?: boolean;
};

export function setApplePayEntitlement(
  merchantIdentifiers: string | string[] | undefined,
  entitlements: Record<string, unknown>
): Record<string, unknown>;

export function setGooglePayMetaData(
  enabled: boolean,
  modResults: AndroidConfig.Manifest.AndroidManifest
): AndroidConfig.Manifest.AndroidManifest;

export const withPaymentsPlugin: ConfigPlugin<PaymentsPluginProps>;

declare const paymentsPlugin: ConfigPlugin<PaymentsPluginProps>;
export default paymentsPlugin;
