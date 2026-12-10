import { type TurboModule, TurboModuleRegistry } from 'react-native';
import type {
  CanAddCardToWalletParams,
  CanAddCardToWalletResult,
  ConfirmPaymentResult,
  ConfirmSetupIntentResult,
  FinancialConnections,
  IsCardInWalletResult,
  PaymentMethod,
  VerifyMicrodepositsParams,
} from '../types';
import type { NativeCallClient, UnsafeObject } from './utils';

export interface Spec extends TurboModule {
  verifyMicrodeposits(
    isPaymentIntent: boolean,
    clientSecret: string,
    params: UnsafeObject<VerifyMicrodepositsParams>,
    client?: UnsafeObject<NativeCallClient> | null
  ): Promise<ConfirmSetupIntentResult | ConfirmPaymentResult>;
  collectBankAccount(
    isPaymentIntent: boolean,
    clientSecret: string,
    params: UnsafeObject<
      Omit<PaymentMethod.CollectBankAccountParams, 'onEvent'>
    >,
    client?: UnsafeObject<NativeCallClient> | null
  ): Promise<ConfirmSetupIntentResult | ConfirmPaymentResult>;
  getConstants(): {
    API_VERSIONS: { CORE: string; ISSUING: string };
    SYSTEM_INFO: {
      sdkVersion: string;
      osVersion: string;
      deviceType: string;
      appName: string;
      appVersion: string;
      isNewArchitecture: boolean;
      reactNativeVersion: string;
    };
  };
  canAddCardToWallet(
    params: UnsafeObject<CanAddCardToWalletParams>
  ): Promise<CanAddCardToWalletResult>;
  isCardInWallet(
    params: UnsafeObject<{ cardLastFour: string }>
  ): Promise<IsCardInWalletResult>;
  collectBankAccountToken(
    clientSecret: string,
    params: UnsafeObject<PaymentMethod.CollectBankAccountTokenParams>,
    client?: UnsafeObject<NativeCallClient> | null
  ): Promise<FinancialConnections.TokenResult>;
  collectFinancialConnectionsAccounts(
    clientSecret: string,
    params: UnsafeObject<FinancialConnections.CollectFinancialConnectionsAccountsParams>,
    client?: UnsafeObject<NativeCallClient> | null
  ): Promise<FinancialConnections.SessionResult>;
  setFinancialConnectionsForceNativeFlow(enabled: boolean): Promise<void>;
  // Events
  addListener: (eventType: string) => void;
  removeListeners: (count: number) => void;
}

export default TurboModuleRegistry.getEnforcing<Spec>('StripeUnextracted');
