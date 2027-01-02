import { type TurboModule, TurboModuleRegistry } from 'react-native';

export interface Spec extends TurboModule {
  openAuthenticatedWebView(
    id: string,
    url: string
  ): Promise<{ url?: string } | null>;
  downloadAndShareFile(
    url: string,
    filename?: string | null
  ): Promise<{ success: boolean; error?: string }>;
  pollAndClearPendingStripeConnectUrls(): Promise<string[]>;
  getConstants(): {
    applicationId?: string;
  };
}

export default TurboModuleRegistry.getEnforcing<Spec>('StripeConnect');
