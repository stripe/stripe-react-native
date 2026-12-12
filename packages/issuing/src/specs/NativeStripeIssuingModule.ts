import { TurboModuleRegistry } from 'react-native';
import type { TurboModule } from 'react-native';

export interface Spec extends TurboModule {
  getConstants(): {
    API_VERSIONS: { ISSUING: string };
  };
  canAddCardToWallet(params: Object): Promise<Object>;
}

export default TurboModuleRegistry.getEnforcing<Spec>('StripeIssuing');
