import { TurboModuleRegistry } from 'react-native';
import type { StripeClient } from '@stripe/react-native-core';

const NATIVE_MODULE = 'StripeFinancialConnections';

export const FINANCIAL_CONNECTIONS_INSTALL_ERROR = {
  code: 'FinancialConnectionsUnavailable',
  message:
    'Install @stripe/react-native-financial-connections to link a bank account.',
};

type BankAccount = {
  id: string;
  bankName: string | null;
  accountHolderName: string | null;
  accountHolderType: string | null;
  currency: string;
  country: string;
  routingNumber: string | null;
  fingerprint: string | null;
  last4: string;
  status: string | null;
};

export type ConnectBankAccountToken = {
  id: string | null;
  livemode: boolean;
  used: boolean;
  type: 'BankAccount';
  created: number | null;
  bankAccount: BankAccount | null;
};

export type CollectBankAccountTokenResult = {
  session?: { accounts: unknown } | null;
  token?: ConnectBankAccountToken | null;
};

export type CollectBankAccountToken = (
  client: StripeClient,
  clientSecret: string,
  params?: { connectedAccountId?: string }
) => Promise<CollectBankAccountTokenResult>;

type FinancialConnectionsModule = {
  collectBankAccountToken?: CollectBankAccountToken;
};

export class FinancialConnectionsInstallError extends Error {
  readonly code = FINANCIAL_CONNECTIONS_INSTALL_ERROR.code;

  constructor() {
    super(FINANCIAL_CONNECTIONS_INSTALL_ERROR.message);
    this.name = 'FinancialConnectionsInstallError';
  }
}

// Metro treats a require inside try as optional. A top-level import would
// install the package for every Connect app.
export function loadCollectBankAccountToken(): CollectBankAccountToken {
  let loaded: FinancialConnectionsModule | undefined;
  try {
    loaded = require('@stripe/react-native-financial-connections');
  } catch {
    throw new FinancialConnectionsInstallError();
  }
  if (loaded == null || typeof loaded.collectBankAccountToken !== 'function') {
    throw new FinancialConnectionsInstallError();
  }
  if (TurboModuleRegistry.get(NATIVE_MODULE) == null) {
    throw new FinancialConnectionsInstallError();
  }
  return loaded.collectBankAccountToken;
}

export function toStripeJsBankAccountToken(token: ConnectBankAccountToken) {
  const bankAccount = token.bankAccount;
  return {
    id: token.id,
    object: 'token' as const,
    type: 'bank_account' as const,
    used: token.used,
    livemode: token.livemode,
    created: token.created,
    bank_account: bankAccount
      ? {
          id: bankAccount.id,
          object: 'bank_account' as const,
          account_holder_name: bankAccount.accountHolderName,
          account_holder_type: bankAccount.accountHolderType,
          bank_name: bankAccount.bankName,
          country: bankAccount.country,
          currency: bankAccount.currency,
          fingerprint: bankAccount.fingerprint,
          last4: bankAccount.last4,
          routing_number: bankAccount.routingNumber,
          status: bankAccount.status,
        }
      : null,
  };
}
