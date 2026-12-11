import { TurboModuleRegistry } from 'react-native';
import type { TurboModule } from 'react-native';

export interface Spec extends TurboModule {
  collectFinancialConnectionsAccounts(
    clientSecret: string,
    params: Object,
    client: Object
  ): Promise<Object>;
  collectBankAccountToken(
    clientSecret: string,
    params: Object,
    client: Object
  ): Promise<Object>;
  collectBankAccount(
    isPaymentIntent: boolean,
    clientSecret: string,
    params: Object,
    client: Object
  ): Promise<Object>;
  verifyMicrodeposits(
    isPaymentIntent: boolean,
    clientSecret: string,
    params: Object,
    client: Object
  ): Promise<Object>;
  setFinancialConnectionsForceNativeFlow(enabled: boolean): Promise<void>;
  addListener(eventType: string): void;
  removeListeners(count: number): void;
}

export default TurboModuleRegistry.getEnforcing<Spec>(
  'StripeFinancialConnections'
);
