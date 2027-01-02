import { TurboModuleRegistry } from 'react-native';
import type { Address, Onramp } from '../types';
import type { InitialiseParams } from './InitialiseParams';
import type { UnsafeObject } from './utils';

export interface Spec {
  initialise(params: UnsafeObject<InitialiseParams>): Promise<void>;
  configureOnramp(
    config: UnsafeObject<Onramp.Configuration>,
    client?: UnsafeObject<{
      publishableKey: string;
      stripeAccountId?: string;
    }> | null
  ): Promise<Onramp.VoidResult>;
  isSamsungPaySupported(): Promise<boolean>;
  hasLinkAccount(email: string): Promise<Onramp.HasLinkAccountResult>;
  registerLinkUser(
    info: UnsafeObject<Onramp.LinkUserInfo>
  ): Promise<Onramp.RegisterLinkUserResult>;
  registerWalletAddress(
    walletAddress: string,
    network: string
  ): Promise<Onramp.VoidResult>;
  deleteWalletAddress(walletId: string): Promise<Onramp.VoidResult>;
  getWalletOwnershipChallenge(
    walletAddress: string,
    network: string
  ): Promise<Onramp.GetWalletOwnershipChallengeResult>;
  submitWalletOwnershipSignature(
    challengeId: string,
    signature: string
  ): Promise<Onramp.SubmitWalletOwnershipSignatureResult>;
  attachKycInfo(
    kycInfo: UnsafeObject<Onramp.KycInfo>
  ): Promise<Onramp.VoidResult>;
  retrieveMissingIdentifiers(): Promise<Onramp.RetrieveMissingIdentifiersResult>;
  submitIdentifiers(
    identifiers: ReadonlyArray<UnsafeObject<Onramp.ComplianceIdentifier>>
  ): Promise<Onramp.SubmitIdentifiersResult>;
  presentUserAttestation(): Promise<Onramp.UserAttestationResult>;
  fulfillKycRequirements(): Promise<Onramp.FulfillKycRequirementsResult>;
  presentTermsAndConditionsIfNeeded(): Promise<Onramp.PartnerTermsResult>;
  presentTermsOfServiceIfNeeded(): Promise<Onramp.PartnerTermsResult>;
  presentKycInfoVerification: (
    updatedAddress: UnsafeObject<Address> | null
  ) => Promise<Onramp.VerifyKycResult>;
  updatePhoneNumber(phone: string): Promise<Onramp.VoidResult>;
  authenticateUserWithToken(
    linkAuthTokenClientSecret: string
  ): Promise<Onramp.VoidResult>;
  verifyIdentity(): Promise<Onramp.VoidResult>;
  collectPaymentMethod(
    paymentMethod: string,
    platformPayParams: UnsafeObject<any>
  ): Promise<Onramp.CollectPaymentMethodResult>;
  provideCheckoutClientSecret(clientSecret: string | null): void;
  createCryptoPaymentToken(): Promise<Onramp.CreateCryptoPaymentTokenResult>;
  performCheckout(onrampSessionId: string): Promise<Onramp.VoidResult>;
  onrampAuthorize(linkAuthIntentId: string): Promise<Onramp.AuthorizeResult>;
  getCryptoTokenDisplayData(
    token: UnsafeObject<Onramp.CryptoPaymentToken>
  ): Promise<Onramp.PaymentDisplayDataResult>;
  logout(): Promise<Onramp.VoidResult>;
  addListener: (eventType: string) => void;
  removeListeners: (count: number) => void;
}

export default TurboModuleRegistry.get('OnrampSdk') as Spec | null;
