import { TurboModuleRegistry } from 'react-native';
import type { TurboModule } from 'react-native';

export interface Spec extends TurboModule {
  initialise(params: Object): Promise<void>;
  configure(params: Object): Promise<void>;
  createRadarSession(client?: Object | null): Promise<Object>;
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
  handleURLCallback(url: string): Promise<boolean>;
}

export default TurboModuleRegistry.getEnforcing<Spec>('StripeCoreSdk');
