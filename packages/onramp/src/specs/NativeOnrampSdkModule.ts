import { type TurboModule, TurboModuleRegistry } from 'react-native';
import type { UnsafeObject } from './utils';

export interface Spec extends TurboModule {
  initialise(params: UnsafeObject<Object>): Promise<void>;
  configureOnramp(
    config: UnsafeObject<Object>,
    client?: UnsafeObject<Object> | null
  ): Promise<Object>;
  destroyOnramp(): Promise<void>;
  isSamsungPaySupported(): Promise<boolean>;
  hasLinkAccount(email: string): Promise<Object>;
  registerLinkUser(info: UnsafeObject<Object>): Promise<Object>;
  registerWalletAddress(
    walletAddress: string,
    network: string
  ): Promise<Object>;
  deleteWalletAddress(walletId: string): Promise<Object>;
  getWalletOwnershipChallenge(
    walletAddress: string,
    network: string
  ): Promise<Object>;
  submitWalletOwnershipSignature(
    challengeId: string,
    signature: string
  ): Promise<Object>;
  attachKycInfo(kycInfo: UnsafeObject<Object>): Promise<Object>;
  retrieveMissingIdentifiers(): Promise<Object>;
  submitIdentifiers(
    identifiers: ReadonlyArray<UnsafeObject<Object>>
  ): Promise<Object>;
  presentUserAttestation(): Promise<Object>;
  fulfillKycRequirements(): Promise<Object>;
  presentTermsAndConditionsIfNeeded(): Promise<Object>;
  presentTermsOfServiceIfNeeded(): Promise<Object>;
  presentKycInfoVerification: (
    updatedAddress: UnsafeObject<Object> | null
  ) => Promise<Object>;
  updatePhoneNumber(phone: string): Promise<Object>;
  authenticateUserWithToken(linkAuthTokenClientSecret: string): Promise<Object>;
  verifyIdentity(): Promise<Object>;
  collectPaymentMethod(
    paymentMethod: string,
    platformPayParams: UnsafeObject<any>
  ): Promise<Object>;
  provideCheckoutClientSecret(clientSecret: string | null): void;
  createCryptoPaymentToken(): Promise<Object>;
  performCheckout(onrampSessionId: string): Promise<Object>;
  onrampAuthorize(linkAuthIntentId: string): Promise<Object>;
  getCryptoTokenDisplayData(token: UnsafeObject<Object>): Promise<Object>;
  logout(): Promise<Object>;
  addListener: (eventType: string) => void;
  removeListeners: (count: number) => void;
}

export default TurboModuleRegistry.get<Spec>('OnrampSdk');
