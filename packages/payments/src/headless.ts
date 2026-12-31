import { TurboModuleRegistry } from 'react-native';
import {
  FailedError,
  stripeErrorFromNative,
  type StripeClient,
} from '@stripe/react-native-core';
import type { Spec as NativeStripePaymentsSpec } from './specs/NativeStripePaymentsModule';
import type * as PaymentIntent from './types/paymentIntent';
import type * as PaymentMethod from './types/paymentMethod';
import type * as SetupIntent from './types/setupIntent';

type NativeEnvelope = {
  error?: unknown;
  paymentIntent?: PaymentIntent.Result;
  setupIntent?: SetupIntent.Result;
  paymentMethod?: PaymentMethod.Result;
  tokenId?: string;
} | null;

type PayloadKey = 'paymentIntent' | 'setupIntent' | 'paymentMethod' | 'tokenId';

const MISSING_CLIENT = 'A StripeClient is required.';

async function invoke(
  call: (sdk: NativeStripePaymentsSpec) => Promise<unknown>,
  client: StripeClient
): Promise<NativeEnvelope> {
  if ((client as StripeClient | null) == null) {
    throw new FailedError(MISSING_CLIENT);
  }
  try {
    const sdk =
      TurboModuleRegistry.getEnforcing<NativeStripePaymentsSpec>(
        'StripePayments'
      );
    return (await call(sdk)) as NativeEnvelope;
  } catch (error) {
    throw stripeErrorFromNative(error);
  }
}

function payload<K extends PayloadKey>(
  result: NativeEnvelope,
  key: K,
  missingMessage: string
): NonNullable<NonNullable<NativeEnvelope>[K]> {
  if (result?.error) {
    throw stripeErrorFromNative(result);
  }
  const value = result?.[key];
  if (value == null || value === '') {
    throw new FailedError(missingMessage);
  }
  return value;
}

/**
 * Confirms a PaymentIntent. Prefer Payment Sheet or Embedded Payment Element
 * when you do not need a custom form.
 *
 * Pass the installed client. Native does not take a per-call client here yet, so the call runs on the installed client: mount a root `StripeClientProvider` or call `installStripeClient` first.
 *
 * @param client Stripe client instance.
 * @param clientSecret PaymentIntent client secret.
 * @param params Payment method type and data. Optional when the intent already has a payment method.
 * @param options Confirm options.
 * @returns The confirmed, or next-action-pending, PaymentIntent.
 * @throws {StripeError} If the confirmation fails or the customer cancels it.
 * @example
 * ```ts
 * try {
 *   const intent = await confirmPayment(client, clientSecret, {
 *     paymentMethodType: 'Card',
 *     paymentMethodData: { billingDetails: { email } },
 *   });
 *   showStatus(intent.status);
 * } catch (error) {
 *   showError(error);
 * }
 * ```
 */
export async function confirmPayment(
  client: StripeClient,
  clientSecret: string,
  params?: PaymentIntent.ConfirmParams,
  options: PaymentIntent.ConfirmOptions = {}
): Promise<PaymentIntent.Result> {
  const result = await invoke(
    (sdk) => sdk.confirmPayment(clientSecret, params ?? null, options),
    client
  );
  return payload(result, 'paymentIntent', 'Missing PaymentIntent');
}

/**
 * Confirms a SetupIntent.
 *
 * Pass the installed client. Native does not take a per-call client here yet, so the call runs on the installed client: mount a root `StripeClientProvider` or call `installStripeClient` first.
 *
 * @param client Stripe client instance.
 * @param clientSecret SetupIntent client secret.
 * @param params Payment method type and data.
 * @param options Confirm options.
 * @returns The confirmed SetupIntent.
 */
export async function confirmSetupIntent(
  client: StripeClient,
  clientSecret: string,
  params: SetupIntent.ConfirmParams,
  options: SetupIntent.ConfirmOptions = {}
): Promise<SetupIntent.Result> {
  const result = await invoke(
    (sdk) => sdk.confirmSetupIntent(clientSecret, params, options),
    client
  );
  return payload(result, 'setupIntent', 'Missing SetupIntent');
}

/**
 * Completes a PaymentIntent that is already in `requires_action`. Call this
 * only when the intent is already waiting on a next action.
 *
 * Pass the installed client. Native does not take a per-call client here yet, so the call runs on the installed client: mount a root `StripeClientProvider` or call `installStripeClient` first.
 *
 * @param client Stripe client instance.
 * @param clientSecret PaymentIntent client secret.
 * @param returnURL Return URL for redirect-based next actions. iOS only; ignored on Android.
 * @returns The PaymentIntent after next-action handling.
 */
export async function handleNextAction(
  client: StripeClient,
  clientSecret: string,
  returnURL?: string
): Promise<PaymentIntent.Result> {
  const result = await invoke(
    (sdk) => sdk.handleNextAction(clientSecret, returnURL ?? null),
    client
  );
  return payload(result, 'paymentIntent', 'Missing PaymentIntent');
}

/**
 * Completes a SetupIntent that is already in `requires_action`.
 *
 * Pass the installed client. Native does not take a per-call client here yet, so the call runs on the installed client: mount a root `StripeClientProvider` or call `installStripeClient` first.
 *
 * @param client Stripe client instance.
 * @param clientSecret SetupIntent client secret.
 * @param returnURL Return URL for redirect-based next actions. iOS only; ignored on Android.
 * @returns The SetupIntent after next-action handling.
 */
export async function handleNextActionForSetup(
  client: StripeClient,
  clientSecret: string,
  returnURL?: string
): Promise<SetupIntent.Result> {
  const result = await invoke(
    (sdk) => sdk.handleNextActionForSetup(clientSecret, returnURL ?? null),
    client
  );
  return payload(result, 'setupIntent', 'Missing SetupIntent');
}

/**
 * Fetches the current PaymentIntent for a client secret.
 *
 * Pass the installed client. Native does not take a per-call client here yet, so the call runs on the installed client: mount a root `StripeClientProvider` or call `installStripeClient` first.
 *
 * @param client Stripe client instance.
 * @param clientSecret PaymentIntent client secret.
 * @returns The latest PaymentIntent snapshot.
 */
export async function retrievePaymentIntent(
  client: StripeClient,
  clientSecret: string
): Promise<PaymentIntent.Result> {
  const result = await invoke(
    (sdk) => sdk.retrievePaymentIntent(clientSecret),
    client
  );
  return payload(result, 'paymentIntent', 'Missing PaymentIntent');
}

/**
 * Fetches the current SetupIntent for a client secret.
 *
 * Pass the installed client. Native does not take a per-call client here yet, so the call runs on the installed client: mount a root `StripeClientProvider` or call `installStripeClient` first.
 *
 * @param client Stripe client instance.
 * @param clientSecret SetupIntent client secret.
 * @returns The latest SetupIntent snapshot.
 */
export async function retrieveSetupIntent(
  client: StripeClient,
  clientSecret: string
): Promise<SetupIntent.Result> {
  const result = await invoke(
    (sdk) => sdk.retrieveSetupIntent(clientSecret),
    client
  );
  return payload(result, 'setupIntent', 'Missing SetupIntent');
}

/**
 * Creates a PaymentMethod from collected details. Does not confirm an intent.
 *
 * Pass the installed client. Native does not take a per-call client here yet, so the call runs on the installed client: mount a root `StripeClientProvider` or call `installStripeClient` first.
 *
 * @param client Stripe client instance.
 * @param params Payment method type and data. Card uses the focused CardField or CardForm on native.
 * @param options Create options.
 * @returns The created PaymentMethod.
 * @throws {StripeError} If the PaymentMethod can't be created.
 * @example
 * ```ts
 * const paymentMethod = await createPaymentMethod(client, {
 *   paymentMethodType: 'Card',
 *   paymentMethodData: { billingDetails: { email } },
 * });
 * await sendToServer(paymentMethod.id);
 * ```
 */
export async function createPaymentMethod(
  client: StripeClient,
  params: PaymentMethod.CreateParams,
  options: PaymentMethod.CreateOptions = {}
): Promise<PaymentMethod.Result> {
  const result = await invoke(
    (sdk) => sdk.createPaymentMethod(params, options),
    client
  );
  return payload(result, 'paymentMethod', 'Missing PaymentMethod');
}

/**
 * Creates a short-lived CVC token for updating a saved card.
 *
 * Pass the installed client. Native does not take a per-call client here yet, so the call runs on the installed client: mount a root `StripeClientProvider` or call `installStripeClient` first.
 *
 * @param client Stripe client instance.
 * @param cvc CVC string.
 * @returns The token id to send to your server for the CVC update.
 */
export async function createTokenForCVCUpdate(
  client: StripeClient,
  cvc: string
): Promise<string> {
  const result = await invoke(
    (sdk) => sdk.createTokenForCVCUpdate(cvc),
    client
  );
  return payload(result, 'tokenId', 'Missing CVC update token');
}
