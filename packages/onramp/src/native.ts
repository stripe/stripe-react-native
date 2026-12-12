import {
  DeviceEventEmitter,
  NativeEventEmitter,
  Platform,
  TurboModuleRegistry,
  type EmitterSubscription,
} from 'react-native';
import type { Spec } from './specs/NativeOnrampSdkModule';
import {
  FailedError,
  stripeErrorFromNative,
  type resolveClientArgs,
} from '@stripe/react-native-core';

export type NativeResult = Record<string, unknown>;

export type OnrampNative = {
  configureOnramp(
    config: Record<string, unknown>,
    client: ReturnType<typeof resolveClientArgs>
  ): Promise<NativeResult>;
  isSamsungPaySupported(): Promise<boolean>;
  hasLinkAccount(email: string): Promise<NativeResult>;
  registerLinkUser(info: Record<string, unknown>): Promise<NativeResult>;
  registerWalletAddress(
    walletAddress: string,
    network: string
  ): Promise<NativeResult>;
  deleteWalletAddress(walletId: string): Promise<NativeResult>;
  getWalletOwnershipChallenge(
    walletAddress: string,
    network: string
  ): Promise<NativeResult>;
  submitWalletOwnershipSignature(
    challengeId: string,
    signature: string
  ): Promise<NativeResult>;
  attachKycInfo(kycInfo: Record<string, unknown>): Promise<NativeResult>;
  retrieveMissingIdentifiers(): Promise<NativeResult>;
  submitIdentifiers(
    identifiers: ReadonlyArray<Record<string, unknown>>
  ): Promise<NativeResult>;
  presentUserAttestation(): Promise<NativeResult>;
  fulfillKycRequirements(): Promise<NativeResult>;
  presentTermsAndConditionsIfNeeded(): Promise<NativeResult>;
  presentTermsOfServiceIfNeeded(): Promise<NativeResult>;
  presentKycInfoVerification(
    updatedAddress: Record<string, unknown> | null
  ): Promise<NativeResult>;
  updatePhoneNumber(phone: string): Promise<NativeResult>;
  authenticateUserWithToken(clientSecret: string): Promise<NativeResult>;
  verifyIdentity(): Promise<NativeResult>;
  collectPaymentMethod(
    paymentMethod: string,
    platformPayParams: Record<string, unknown>
  ): Promise<NativeResult>;
  provideCheckoutClientSecret(clientSecret: string | null): void;
  createCryptoPaymentToken(): Promise<NativeResult>;
  performCheckout(onrampSessionId: string): Promise<NativeResult>;
  onrampAuthorize(linkAuthIntentId: string): Promise<NativeResult>;
  getCryptoTokenDisplayData(
    token: Record<string, unknown>
  ): Promise<NativeResult>;
  logout(): Promise<NativeResult>;
};

const MODULE_UNAVAILABLE =
  'The Onramp native module is not available. Install @stripe/react-native-onramp in the app and rebuild it.';

const CHECKOUT_CLIENT_SECRET_REQUESTED = 'onCheckoutClientSecretRequested';

export function onrampNative(): OnrampNative {
  // The package spec registers OnrampSdk. Resolve it on each call so tests can
  // install a registry spy before the first native call.
  const native = TurboModuleRegistry.get<Spec>('OnrampSdk');
  if (native == null) {
    throw new FailedError(MODULE_UNAVAILABLE);
  }
  return native as unknown as OnrampNative;
}

export async function callNative(
  run: () => Promise<NativeResult>
): Promise<NativeResult> {
  let result: NativeResult;
  try {
    result = await run();
  } catch (caught) {
    throw stripeErrorFromNative(caught);
  }
  if (result?.error != null) {
    throw stripeErrorFromNative(result);
  }
  return result ?? {};
}

export type CheckoutClientSecretRequest = { onrampSessionId?: unknown };

export function addCheckoutClientSecretListener(
  native: OnrampNative,
  handler: (event?: CheckoutClientSecretRequest) => void
): EmitterSubscription {
  if (Platform.OS === 'ios') {
    return new NativeEventEmitter(native as never).addListener(
      CHECKOUT_CLIENT_SECRET_REQUESTED,
      handler
    );
  }
  return DeviceEventEmitter.addListener(
    CHECKOUT_CLIENT_SECRET_REQUESTED,
    handler
  );
}
