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

/**
 * @internal
 * `urlScheme` of the installed process client. Undefined when no client is
 * installed or the installed client has no `urlScheme`.
 */
export declare function installedClientUrlScheme(): string | undefined;

/**
 * @internal
 * `urlScheme` of a core install that is in flight. Undefined when no install
 * is pending or the pending client has no `urlScheme`. While that install
 * runs, `installedClientUrlScheme` is unset.
 */
export declare function pendingClientUrlScheme(): string | undefined;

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
 * Guards legacy hook and component call sites under any provider whose client
 * is not the process client: a nested provider, a sibling root that is not
 * the most recently mounted root, or any provider after a later
 * `installStripeClient` call installed a different client. Under any provider
 * before any client is installed, the guard passes and native reports not
 * initialised. Imperative `functions.ts` exports stay on the silent path and
 * must not use this hook.
 */
export declare function useLegacyClientGuard(): {
  check(): LegacyClientMismatchError | null;
};
