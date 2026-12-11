import { useCallback } from 'react';
import {
  collectBankAccountForPayment,
  collectBankAccountForSetup,
  collectBankAccountToken,
  collectFinancialConnectionsAccounts,
} from './functions';
import type {
  CollectBankAccountForPaymentConfiguration,
  CollectBankAccountForSetupConfiguration,
  CollectBankAccountTokenResult,
  CollectFinancialConnectionsAccountsResult,
  FinancialConnectionsAccountsSheetConfiguration,
  FinancialConnectionsTokenSheetConfiguration,
  PaymentIntent,
  SetupIntent,
  UseCollectBankAccountForPaymentOptions,
  UseCollectBankAccountForSetupOptions,
  UseFinancialConnectionsAccountsSheetOptions,
  UseFinancialConnectionsTokenSheetOptions,
} from './types';
import { useConfiguredSheet } from './useSheet';

/**
 * React hook for the [Collect an account to build data-powered products](https://stripe.com/docs/financial-connections/other-data-powered-products) flow.
 * Loads the configuration from `getConfiguration`, then `present` runs collectFinancialConnectionsAccounts with it.
 * Use `status` to display loading state (like showing a spinner).
 * A completed `present()` spends the client secret: `status` becomes `idle` and `present()` throws until you call `reload()`.
 */
export function useFinancialConnectionsAccountsSheet(
  options: UseFinancialConnectionsAccountsSheetOptions
): {
  status: ReturnType<typeof useConfiguredSheet>['status'];
  error: Error | null;
  reload: () => Promise<void>;
  present: () => Promise<CollectFinancialConnectionsAccountsResult>;
} {
  const presentSheet = useCallback(
    (
      client: Parameters<typeof collectFinancialConnectionsAccounts>[0],
      configuration: FinancialConnectionsAccountsSheetConfiguration
    ) => {
      const { clientSecret, ...params } = configuration;
      return collectFinancialConnectionsAccounts(client, clientSecret, params);
    },
    []
  );
  return useConfiguredSheet(
    'useFinancialConnectionsAccountsSheet',
    options,
    presentSheet
  );
}

/**
 * React hook for the [Add a Financial Connections Account to a US Custom Connect](https://stripe.com/docs/financial-connections/connect-payouts) account flow.
 * Loads the configuration from `getConfiguration`, then `present` runs collectBankAccountToken with it.
 * Use `status` to display loading state (like showing a spinner).
 * A completed `present()` spends the client secret: `status` becomes `idle` and `present()` throws until you call `reload()`.
 */
export function useFinancialConnectionsTokenSheet(
  options: UseFinancialConnectionsTokenSheetOptions
): {
  status: ReturnType<typeof useConfiguredSheet>['status'];
  error: Error | null;
  reload: () => Promise<void>;
  present: () => Promise<CollectBankAccountTokenResult>;
} {
  const presentSheet = useCallback(
    (
      client: Parameters<typeof collectBankAccountToken>[0],
      configuration: FinancialConnectionsTokenSheetConfiguration
    ) => {
      const { clientSecret, ...params } = configuration;
      return collectBankAccountToken(client, clientSecret, params);
    },
    []
  );
  return useConfiguredSheet(
    'useFinancialConnectionsTokenSheet',
    options,
    presentSheet
  );
}

/**
 * Loads the configuration from `getConfiguration`, then `present` runs collectBankAccountForPayment with it.
 * A completed `present()` consumes the configuration: `status` becomes `idle`; call `reload()` before presenting again.
 */
export function useCollectBankAccountForPayment(
  options: UseCollectBankAccountForPaymentOptions
): {
  status: ReturnType<typeof useConfiguredSheet>['status'];
  error: Error | null;
  reload: () => Promise<void>;
  present: () => Promise<PaymentIntent.Result>;
} {
  const presentSheet = useCallback(
    (
      client: Parameters<typeof collectBankAccountForPayment>[0],
      configuration: CollectBankAccountForPaymentConfiguration
    ) => {
      const { clientSecret, ...params } = configuration;
      return collectBankAccountForPayment(client, clientSecret, params);
    },
    []
  );
  return useConfiguredSheet(
    'useCollectBankAccountForPayment',
    options,
    presentSheet
  );
}

/**
 * Loads the configuration from `getConfiguration`, then `present` runs collectBankAccountForSetup with it.
 * A completed `present()` consumes the configuration: `status` becomes `idle`; call `reload()` before presenting again.
 */
export function useCollectBankAccountForSetup(
  options: UseCollectBankAccountForSetupOptions
): {
  status: ReturnType<typeof useConfiguredSheet>['status'];
  error: Error | null;
  reload: () => Promise<void>;
  present: () => Promise<SetupIntent.Result>;
} {
  const presentSheet = useCallback(
    (
      client: Parameters<typeof collectBankAccountForSetup>[0],
      configuration: CollectBankAccountForSetupConfiguration
    ) => {
      const { clientSecret, ...params } = configuration;
      return collectBankAccountForSetup(client, clientSecret, params);
    },
    []
  );
  return useConfiguredSheet(
    'useCollectBankAccountForSetup',
    options,
    presentSheet
  );
}
