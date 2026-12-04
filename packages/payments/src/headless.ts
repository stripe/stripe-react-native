import { TurboModuleRegistry } from 'react-native';
import {
  FailedError,
  resolveClientArgs,
  stripeErrorFromNative,
  type StripeClient,
} from '@stripe/react-native-core';
import type { Spec as NativeStripeSdkSpec } from '../../../src/specs/NativeStripeSdkModule';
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

type NativeSdk = Pick<
  NativeStripeSdkSpec,
  | 'confirmPayment'
  | 'confirmSetupIntent'
  | 'handleNextAction'
  | 'handleNextActionForSetup'
  | 'retrievePaymentIntent'
  | 'retrieveSetupIntent'
  | 'createPaymentMethod'
  | 'createTokenForCVCUpdate'
>;

async function invoke(
  call: (sdk: NativeSdk, nativeClient: ReturnType<typeof resolveClientArgs>) => Promise<NativeEnvelope>,
  client: StripeClient
): Promise<NativeEnvelope> {
  try {
    const sdk = TurboModuleRegistry.getEnforcing('StripePayments') as NativeSdk;
    return await call(sdk, resolveClientArgs(client));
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

export async function confirmPayment(
  client: StripeClient,
  clientSecret: string,
  params?: PaymentIntent.ConfirmParams,
  options: PaymentIntent.ConfirmOptions = {}
): Promise<PaymentIntent.Result> {
  const result = await invoke((sdk, nativeClient) =>
    sdk.confirmPayment(clientSecret, params ?? null, options, nativeClient), client
  );
  return payload(result, 'paymentIntent', 'Missing PaymentIntent');
}

export async function confirmSetupIntent(
  client: StripeClient,
  clientSecret: string,
  params: SetupIntent.ConfirmParams,
  options: SetupIntent.ConfirmOptions = {}
): Promise<SetupIntent.Result> {
  const result = await invoke((sdk, nativeClient) =>
    sdk.confirmSetupIntent(clientSecret, params, options, nativeClient), client
  );
  return payload(result, 'setupIntent', 'Missing SetupIntent');
}

export async function handleNextAction(
  client: StripeClient,
  clientSecret: string,
  returnURL?: string
): Promise<PaymentIntent.Result> {
  const result = await invoke((sdk, nativeClient) =>
    sdk.handleNextAction(clientSecret, returnURL ?? null, nativeClient), client
  );
  return payload(result, 'paymentIntent', 'Missing PaymentIntent');
}

export async function handleNextActionForSetup(
  client: StripeClient,
  clientSecret: string,
  returnURL?: string
): Promise<SetupIntent.Result> {
  const result = await invoke((sdk, nativeClient) =>
    sdk.handleNextActionForSetup(clientSecret, returnURL ?? null, nativeClient), client
  );
  return payload(result, 'setupIntent', 'Missing SetupIntent');
}

export async function retrievePaymentIntent(
  client: StripeClient,
  clientSecret: string
): Promise<PaymentIntent.Result> {
  const result = await invoke((sdk, nativeClient) =>
    sdk.retrievePaymentIntent(clientSecret, nativeClient), client
  );
  return payload(result, 'paymentIntent', 'Missing PaymentIntent');
}

export async function retrieveSetupIntent(
  client: StripeClient,
  clientSecret: string
): Promise<SetupIntent.Result> {
  const result = await invoke((sdk, nativeClient) =>
    sdk.retrieveSetupIntent(clientSecret, nativeClient), client
  );
  return payload(result, 'setupIntent', 'Missing SetupIntent');
}

export async function createPaymentMethod(
  client: StripeClient,
  params: PaymentMethod.CreateParams,
  options: PaymentMethod.CreateOptions = {}
): Promise<PaymentMethod.Result> {
  const result = await invoke((sdk, nativeClient) =>
    sdk.createPaymentMethod(params, options, nativeClient), client
  );
  return payload(result, 'paymentMethod', 'Missing PaymentMethod');
}

export async function createTokenForCVCUpdate(
  client: StripeClient,
  cvc: string
): Promise<string> {
  const result = await invoke((sdk, nativeClient) =>
    sdk.createTokenForCVCUpdate(cvc, nativeClient), client
  );
  return payload(result, 'tokenId', 'Missing CVC update token');
}
