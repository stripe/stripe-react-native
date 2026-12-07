import React from 'react';
import type { ConfigurationParams as ThreeDSecureConfiguration } from './threeDSecure';

export type AppInfo = {
  name: string;
  version: string;
  url: string;
  partnerId?: string;
};

export type StripeClientOptions = {
  publishableKey: string;
  stripeAccountId?: string;
  iosMerchantIdentifier?: string;
  iosUrlScheme?: string;
  /**
   * Android ignores `iosUrlScheme` unless this is true. Redirect payment
   * methods need the scheme so PaymentSheet can open the return URL.
   */
  setReturnUrlSchemeOnAndroid?: boolean;
  threeDSecure?: ThreeDSecureConfiguration;
  advancedFraudSignalsEnabled?: boolean;
};

export type StripeClient = {
  readonly publishableKey: string;
  readonly stripeAccountId?: string;
  readonly iosMerchantIdentifier?: string;
  readonly iosUrlScheme?: string;
  readonly setReturnUrlSchemeOnAndroid?: boolean;
  readonly threeDSecure?: ThreeDSecureConfiguration;
  readonly advancedFraudSignalsEnabled?: boolean;
  readonly appInfo: AppInfo;
  createRadarSession(): Promise<string>;
};

export declare function installStripeClient(
  client: StripeClient
): Promise<void>;

export declare function createStripeClient(
  options: StripeClientOptions
): StripeClient;

export declare function StripeClientProvider({
  client,
  children,
}: {
  client: StripeClient;
  children: React.ReactNode;
}): React.ReactElement;

export declare function useStripeClient(): StripeClient | null;
