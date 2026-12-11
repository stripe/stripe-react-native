import { FailedError, stripeErrorFromNative } from '@stripe/react-native-core';
import { addCheckoutClientSecretListener, callNative } from './native';
import { sessionInternals } from './session';
import type {
  CollectPaymentMethodSuccess,
  CryptoPaymentToken,
  KycInfo,
  OnrampPlatformPayParams,
  OnrampSession,
  PaymentMethodDisplayData,
  RegisterWalletAddressParams,
} from './types';

const CHECKOUT_RUNNING = 'performCheckout is already running on this session.';
const MISSING_DISPLAY_DATA = 'Missing payment method display data';

/**
 * Preview. Whether Samsung Pay can collect a payment method. Resolves `true`
 * only on Android, when the session was created with `samsungPay` and the
 * device supports it. Resolves `false` on iOS.
 */
export async function isSamsungPaySupported(
  onramp: OnrampSession
): Promise<boolean> {
  const { native } = sessionInternals(onramp);
  try {
    return (await native.isSamsungPaySupported()) === true;
  } catch (caught) {
    throw stripeErrorFromNative(caught);
  }
}

/** Preview. Registers a crypto wallet address on the Link account. */
export async function registerWalletAddress(
  onramp: OnrampSession,
  params: RegisterWalletAddressParams
): Promise<void> {
  const { native } = sessionInternals(onramp);
  await callNative(() =>
    native.registerWalletAddress(params.walletAddress, params.network)
  );
}

async function createCryptoPaymentToken(
  onramp: OnrampSession
): Promise<string> {
  const { native } = sessionInternals(onramp);
  const result = await callNative(() => native.createCryptoPaymentToken());
  if (typeof result.cryptoPaymentToken !== 'string') {
    throw new FailedError('Missing crypto payment token');
  }
  return result.cryptoPaymentToken;
}

/**
 * Preview. Presents UI to collect or select a payment method. Platform Pay
 * parameters are required for `PlatformPay` and `SamsungPay` only. Cancel and
 * failure throw.
 */
export function collectPaymentMethod(
  onramp: OnrampSession,
  paymentMethod: 'Card' | 'BankAccount' | 'CardAndBankAccount'
): Promise<CollectPaymentMethodSuccess>;
export function collectPaymentMethod(
  onramp: OnrampSession,
  paymentMethod: 'PlatformPay' | 'SamsungPay',
  platformPayParams: OnrampPlatformPayParams
): Promise<CollectPaymentMethodSuccess>;
export async function collectPaymentMethod(
  onramp: OnrampSession,
  paymentMethod: string,
  platformPayParams?: OnrampPlatformPayParams
): Promise<CollectPaymentMethodSuccess> {
  const { native } = sessionInternals(onramp);
  const result = await callNative(() =>
    native.collectPaymentMethod(paymentMethod, { ...platformPayParams })
  );
  if (result.displayData == null) {
    throw new FailedError(MISSING_DISPLAY_DATA);
  }
  const success: CollectPaymentMethodSuccess = {
    displayData: result.displayData as PaymentMethodDisplayData,
    createCryptoPaymentToken: () => createCryptoPaymentToken(onramp),
  };
  if (result.kycInfo != null) {
    success.kycInfo = result.kycInfo as KycInfo;
  }
  return success;
}

/**
 * Preview. Builds display data (icon, label, sublabel) from the card or US
 * bank account details of a crypto payment token.
 */
export async function getCryptoTokenDisplayData(
  onramp: OnrampSession,
  token: CryptoPaymentToken
): Promise<PaymentMethodDisplayData> {
  const { native } = sessionInternals(onramp);
  const result = await callNative(() =>
    native.getCryptoTokenDisplayData({ ...token })
  );
  if (result.displayData == null) {
    throw new FailedError(MISSING_DISPLAY_DATA);
  }
  return result.displayData as PaymentMethodDisplayData;
}

/**
 * Preview. Runs checkout for an onramp session. `getCheckoutClientSecret`
 * runs when the native SDK asks for the checkout client secret. If it
 * throws, checkout rejects with that error. A second call on the same session
 * while one is running throws.
 */
export async function performCheckout(
  onramp: OnrampSession,
  onrampSessionId: string,
  getCheckoutClientSecret: (onrampSessionId: string) => Promise<string>
): Promise<void> {
  const internals = sessionInternals(onramp);
  if (internals.checkoutRunning) {
    throw new FailedError(CHECKOUT_RUNNING);
  }
  const { native } = internals;
  let callbackError: unknown = null;
  let hasCallbackError = false;
  const subscription = addCheckoutClientSecretListener(native, () => {
    // Start the call inside the chain so a synchronous throw becomes a rejection.
    Promise.resolve()
      .then(() => getCheckoutClientSecret(onrampSessionId))
      .then(
        (clientSecret) => native.provideCheckoutClientSecret(clientSecret),
        (caught: unknown) => {
          callbackError = caught;
          hasCallbackError = true;
          native.provideCheckoutClientSecret(null);
        }
      );
  });
  const remove = () => subscription.remove();
  internals.teardown.add(remove);
  internals.checkoutRunning = true;
  try {
    await callNative(() => native.performCheckout(onrampSessionId));
  } catch (caught) {
    throw hasCallbackError ? callbackError : caught;
  } finally {
    internals.checkoutRunning = false;
    internals.teardown.delete(remove);
    remove();
  }
}
