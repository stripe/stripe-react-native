import { TurboModuleRegistry, type TurboModule } from 'react-native';

export type AuthenticatedWebViewResult = {
  url?: string;
};

export type SharedFileResult = {
  success: boolean;
  error?: string;
  message?: string;
};

export interface Spec extends TurboModule {
  openAuthenticatedWebView(
    authId: string,
    url: string
  ): Promise<AuthenticatedWebViewResult | null>;
  downloadAndShareFile(
    url: string,
    filename: string | null
  ): Promise<SharedFileResult>;
  authWebViewDeepLinkHandled(authId: string): Promise<void>;
  storeStripeConnectDeepLink(url: string): Promise<void>;
  pollAndClearPendingStripeConnectUrls(): Promise<string[]>;
}

export default TurboModuleRegistry.getEnforcing<Spec>('StripeConnect');
