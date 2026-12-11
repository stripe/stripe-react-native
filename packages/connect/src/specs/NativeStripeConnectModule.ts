import { TurboModuleRegistry, type TurboModule } from 'react-native';

/**
 * iOS resolves `{ url }` on redirect, `null` on cancel, and `{ error }` on
 * failure. Android resolves `null` once the Custom Tab opens (the return URL
 * arrives through the deep-link queue) and `{ error }` if it cannot open.
 */
export type AuthenticatedWebViewResult = {
  url?: string;
  error?: {
    code: string;
    message: string;
  };
};

/**
 * `success` means different things per platform: Android reports `true` once
 * the share chooser launches, while iOS reports the share sheet's completion
 * (`false` when the user dismisses it without sharing).
 */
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
