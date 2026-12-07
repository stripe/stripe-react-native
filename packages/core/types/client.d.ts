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
  createRadarSession(): Promise<string>;
};

export declare function configureStripe(config: {
  threeDSecure?: ThreeDSecureConfiguration;
  advancedFraudSignalsEnabled?: boolean;
}): Promise<void>;

/**
 * Low-level. Replaces the process client in call order with other installs.
 * Prefer a root `StripeClientProvider`. Package code must not call this; pass
 * `resolveClientArgs(client)` with each native call. A root provider that
 * mounts or unmounts later reinstalls its own client.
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

export type LegacyClientMismatchError = {
  code: 'Failed';
  stripeErrorCode: 'client_mismatch';
  message: string;
};

export type ProcessClientComparison = 'match' | 'mismatch' | 'not_initialized';

/** @internal */
export declare function compareClientToProcessClient(
  client: StripeClient
): ProcessClientComparison;

/**
 * @internal
 * Guards legacy hook and component call sites under a nested provider whose
 * client differs from the process client.
 */
export declare function useLegacyClientGuard(): {
  check(): LegacyClientMismatchError | null;
};
