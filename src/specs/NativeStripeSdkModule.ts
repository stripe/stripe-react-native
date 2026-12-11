import { type TurboModule, TurboModuleRegistry } from 'react-native';
import type {
  CanAddCardToWalletParams,
  CanAddCardToWalletResult,
  IsCardInWalletResult,
} from '../types';
import type { UnsafeObject } from './utils';

export interface Spec extends TurboModule {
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
  openAuthenticatedWebView(
    id: string,
    url: string
  ): Promise<{ url?: string } | null>;
  downloadAndShareFile(
    url: string,
    filename?: string | null
  ): Promise<{ success: boolean; error?: string }>;
  authWebViewDeepLinkHandled(id: string): Promise<void>;
  storeStripeConnectDeepLink(url: string): Promise<void>;
  pollAndClearPendingStripeConnectUrls(): Promise<string[]>;
  // Events
  addListener: (eventType: string) => void;
  removeListeners: (count: number) => void;
}

export default TurboModuleRegistry.getEnforcing<Spec>('StripeUnextracted');
