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
};

export type StripeClient = {
  readonly publishableKey: string;
  readonly stripeAccountId?: string;
  readonly iosMerchantIdentifier?: string;
  readonly iosUrlScheme?: string;
  readonly appInfo: AppInfo;
  /**
   * Runs on the installed process client whatever client it is called on.
   */
  createRadarSession(): Promise<string>;
};

export declare function configureStripe(config: {
  threeDSecure?: ThreeDSecureConfiguration;
  advancedFraudSignalsEnabled?: boolean;
}): Promise<void>;

/**
 * Low-level. Replaces the process client in call order with other installs.
 * Prefer a root `StripeClientProvider`. Package code must not call this; pass
 * `resolveClientArgs(client)` with each native call. Mounting or unmounting a
 * root provider, or changing a root provider's client, installs the most
 * recently mounted root that is still mounted and replaces this install.
 */
export declare function installStripeClient(
  client: StripeClient
): Promise<void>;

export declare function resolveClientArgs(client: StripeClient): {
  publishableKey: string;
  stripeAccountId?: string;
  merchantIdentifier?: string;
  urlScheme?: string;
};

export declare function createStripeClient(
  options: StripeClientOptions
): StripeClient;

export declare function StripeClientProvider({
  client,
  threeDSecure,
  advancedFraudSignalsEnabled,
  children,
}: {
  client: StripeClient;
  children: React.ReactNode;
  threeDSecure?: ThreeDSecureConfiguration;
  advancedFraudSignalsEnabled?: boolean;
}): React.ReactElement;

export declare function useStripeClient(): StripeClient | null;
