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
  CreateRadarSessionResult,
} from '../types';
import type { InitialiseParams } from './InitialiseParams';
import type { UnsafeObject } from './utils';

export interface Spec extends TurboModule {
  initialise(params: UnsafeObject<InitialiseParams>): Promise<void>;
  handleURLCallback(url: string): Promise<boolean>;
  verifyMicrodeposits(
    isPaymentIntent: boolean,
    clientSecret: string,
    params: UnsafeObject<VerifyMicrodepositsParams>
  ): Promise<ConfirmSetupIntentResult | ConfirmPaymentResult>;
  collectBankAccount(
    isPaymentIntent: boolean,
    clientSecret: string,
    params: UnsafeObject<
      Omit<PaymentMethod.CollectBankAccountParams, 'onEvent'>
    >
  ): Promise<ConfirmSetupIntentResult | ConfirmPaymentResult>;
  getConstants(): {
    API_VERSIONS: { CORE: string; ISSUING: string };
    SYSTEM_INFO: {
      sdkVersion: string;
      osVersion: string;
      deviceType: string;
      appName: string;
      appVersion: string;
      applicationId?: string;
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
    params: UnsafeObject<PaymentMethod.CollectBankAccountTokenParams>
  ): Promise<FinancialConnections.TokenResult>;
  collectFinancialConnectionsAccounts(
    clientSecret: string,
    params: UnsafeObject<FinancialConnections.CollectFinancialConnectionsAccountsParams>
  ): Promise<FinancialConnections.SessionResult>;
  createRadarSession(): Promise<CreateRadarSessionResult>;

  setFinancialConnectionsForceNativeFlow(enabled: boolean): Promise<void>;

  // Events
  addListener: (eventType: string) => void;
  removeListeners: (count: number) => void;
}

export default TurboModuleRegistry.getEnforcing<Spec>('StripeSdk');
