import { FailedError, stripeErrorFromNative } from '@stripe/react-native-core';
import { addCheckoutClientSecretListener, callNative } from './native';
import { SESSION_DESTROYED, sessionInternals } from './session';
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

// Checkouts still running on a live session, per onrampSessionId. A request
// for an id with a live checkout belongs to that checkout, so an abandoned
// listener leaves it alone.
const liveCheckouts = new Map<string, { count: number }>();

function retainLiveCheckout(onrampSessionId: string): () => void {
  let live = liveCheckouts.get(onrampSessionId);
  if (live == null) {
    live = { count: 0 };
    liveCheckouts.set(onrampSessionId, live);
  }
  live.count += 1;
  const entry = live;
  let released = false;
  return () => {
    if (released) {
      return;
    }
    released = true;
    entry.count -= 1;
    if (entry.count === 0) {
      liveCheckouts.delete(onrampSessionId);
    }
  };
}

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
 * while one is running throws. If the session ends while native still needs
 * the client secret, checkout rejects with "This Onramp session has been
 * destroyed."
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
  // Set from callbacks, so it is held in an object rather than narrowed.
  const outcome: { failure?: { error: unknown } } = {};
  // Native asked for the secret and has not had an answer yet.
  let requested = false;
  // Native has the secret, so ending the session no longer fails checkout.
  let answered = false;
  let abandoned = false;
  const provide = (clientSecret: string | null) => {
    requested = false;
    native.provideCheckoutClientSecret(clientSecret);
  };
  // The listener outlives the session: native can ask after teardown, and
  // only an answer releases its wait.
  const subscription = addCheckoutClientSecretListener(native, (event) => {
    const requestedId = event?.onrampSessionId;
    if (typeof requestedId === 'string' && requestedId !== onrampSessionId) {
      return;
    }
    if (abandoned) {
      if (!liveCheckouts.has(onrampSessionId)) {
        native.provideCheckoutClientSecret(null);
      }
      return;
    }
    requested = true;
    // Start the call inside the chain so a synchronous throw becomes a rejection.
    Promise.resolve()
      .then(() => getCheckoutClientSecret(onrampSessionId))
      .then(
        (clientSecret) => {
          if (!abandoned) {
            answered = true;
            provide(clientSecret);
          }
        },
        (caught: unknown) => {
          if (!abandoned) {
            outcome.failure = { error: caught };
            provide(null);
          }
        }
      );
  });
  const releaseLiveCheckout = retainLiveCheckout(onrampSessionId);
  const abandon = () => {
    abandoned = true;
    releaseLiveCheckout();
    if (!answered) {
      outcome.failure = { error: new FailedError(SESSION_DESTROYED) };
    }
    if (requested) {
      provide(null);
    }
  };
  internals.teardown.add(abandon);
  internals.checkoutRunning = true;
  try {
    await callNative(() => native.performCheckout(onrampSessionId));
  } catch (caught) {
    throw outcome.failure != null ? outcome.failure.error : caught;
  } finally {
    internals.checkoutRunning = false;
    internals.teardown.delete(abandon);
    releaseLiveCheckout();
    subscription.remove();
  }
}
