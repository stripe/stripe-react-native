import { Platform } from 'react-native';
import {
  FailedError,
  resolveClientArgs,
  stripeErrorFromNative,
  type StripeClient,
} from '@stripe/react-native-core';
import {
  getNativeFinancialConnections,
  subscribeFinancialConnectionsEvents,
  type NativeEnvelope,
  type NativeFinancialConnections,
} from './native';
import type {
  CollectBankAccountParams,
  CollectBankAccountTokenParams,
  CollectBankAccountTokenResult,
  CollectFinancialConnectionsAccountsParams,
  CollectFinancialConnectionsAccountsResult,
  PaymentIntent,
  PreCollectedConsent,
  SetupIntent,
  VerifyMicrodepositsParams,
} from './types';

const US_BANK_ACCOUNT =
  'collectBankAccount currently only accepts the USBankAccount payment method type.';
const MISSING_NAME =
  'You must provide a name when collecting US bank account details.';
const MICRODEPOSIT_XOR =
  'You must provide either amounts OR descriptorCode, not both.';
const CONSENT_ERROR =
  'preCollectedConsent must include a non-empty consent string and a numeric collectedAt timestamp.';
const MISSING_CLIENT = 'A StripeClient is required.';

type PayloadKey = 'session' | 'paymentIntent' | 'setupIntent';
type NativeClient = ReturnType<typeof resolveClientArgs>;

function bridgeParams<T extends { onEvent?: unknown }>(
  params: T
): Omit<T, 'onEvent'> {
  const rest = { ...params };
  delete rest.onEvent;
  return rest;
}

function assertConsent(consent: PreCollectedConsent | undefined): void {
  if (consent == null) {
    return;
  }
  if (
    typeof consent.consent !== 'string' ||
    consent.consent.length === 0 ||
    typeof consent.collectedAt !== 'number' ||
    !Number.isFinite(consent.collectedAt)
  ) {
    throw new FailedError(CONSENT_ERROR);
  }
}

function assertBankAccountParams(params: CollectBankAccountParams): void {
  if (params.paymentMethodType !== 'USBankAccount') {
    throw new FailedError(US_BANK_ACCOUNT);
  }
  const name = params.paymentMethodData?.billingDetails?.name;
  if (typeof name !== 'string' || name.length === 0) {
    throw new FailedError(MISSING_NAME);
  }
  assertConsent(params.preCollectedConsent);
}

function assertMicrodeposits(params: VerifyMicrodepositsParams): void {
  const hasAmounts = params.amounts != null;
  const hasCode =
    params.descriptorCode != null && params.descriptorCode.length > 0;
  if (hasAmounts === hasCode) {
    throw new FailedError(MICRODEPOSIT_XOR);
  }
  if (params.amounts != null) {
    const amounts = params.amounts;
    const integers = amounts.every((value) => Number.isInteger(value));
    if (amounts.length !== 2 || !integers) {
      throw new FailedError(
        `Expected 2 integers in the amounts array, but received ${amounts.length}`
      );
    }
  }
}

async function invoke(
  client: StripeClient,
  call: (
    sdk: NativeFinancialConnections,
    nativeClient: NativeClient
  ) => Promise<Object>
): Promise<NativeEnvelope> {
  if ((client as StripeClient | null) == null) {
    throw new FailedError(MISSING_CLIENT);
  }
  try {
    return (await call(
      getNativeFinancialConnections(),
      resolveClientArgs(client)
    )) as NativeEnvelope;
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
  if (value == null) {
    throw new FailedError(missingMessage);
  }
  return value;
}

async function withEvents<T>(
  onEvent: CollectFinancialConnectionsAccountsParams['onEvent'],
  run: () => Promise<T>
): Promise<T> {
  const unsubscribe = subscribeFinancialConnectionsEvents(onEvent);
  try {
    return await run();
  } finally {
    unsubscribe();
  }
}

/**
 * Use collectFinancialConnectionsAccounts in the [Collect an account to build data-powered products](https://stripe.com/docs/financial-connections/other-data-powered-products) flow.
 * When called, it will load the Authentication Flow, an on-page modal UI which allows your user to securely link their external financial account.
 * @param {StripeClient} client The StripeClient that runs the flow.
 * @param {string} clientSecret The client_secret of the [Financial Connections Session](https://stripe.com/docs/api/financial_connections/session).
 * @param {CollectFinancialConnectionsAccountsParams} params Optional parameters.
 * @returns A promise that resolves to an object containing a `session` field.
 * @throws {StripeError} If the flow fails, is canceled, or the parameters are invalid.
 */
export async function collectFinancialConnectionsAccounts(
  client: StripeClient,
  clientSecret: string,
  params: CollectFinancialConnectionsAccountsParams = {}
): Promise<CollectFinancialConnectionsAccountsResult> {
  assertConsent(params.preCollectedConsent);
  return withEvents(params.onEvent, async () => {
    const result = await invoke(client, (sdk, nativeClient) =>
      sdk.collectFinancialConnectionsAccounts(
        clientSecret,
        bridgeParams(params),
        nativeClient
      )
    );
    return {
      session: payload(
        result,
        'session',
        'Missing Financial Connections session'
      ),
    };
  });
}

/**
 * Use collectBankAccountToken in the [Add a Financial Connections Account to a US Custom Connect](https://stripe.com/docs/financial-connections/connect-payouts) account flow.
 * When called, it will load the Authentication Flow, an on-page modal UI which allows your user to securely link their external financial account for payouts.
 * @param {StripeClient} client The StripeClient that runs the flow.
 * @param {string} clientSecret The client_secret of the [Financial Connections Session](https://stripe.com/docs/api/financial_connections/session).
 * @param {CollectBankAccountTokenParams} params Optional parameters.
 * @returns A promise that resolves to an object containing `session` and `token` fields. `token` is `null` when the iOS SDK completes without one.
 * @throws {StripeError} If the flow fails, is canceled, or the parameters are invalid.
 */
export async function collectBankAccountToken(
  client: StripeClient,
  clientSecret: string,
  params: CollectBankAccountTokenParams = {}
): Promise<CollectBankAccountTokenResult> {
  assertConsent(params.preCollectedConsent);
  return withEvents(params.onEvent, async () => {
    const result = await invoke(client, (sdk, nativeClient) =>
      sdk.collectBankAccountToken(
        clientSecret,
        bridgeParams(params),
        nativeClient
      )
    );
    return {
      session: payload(
        result,
        'session',
        'Missing Financial Connections session'
      ),
      token: result?.token ?? null,
    };
  });
}

export async function collectBankAccountForPayment(
  client: StripeClient,
  clientSecret: string,
  params: CollectBankAccountParams
): Promise<PaymentIntent.Result> {
  assertBankAccountParams(params);
  return withEvents(params.onEvent, async () => {
    const result = await invoke(client, (sdk, nativeClient) =>
      sdk.collectBankAccount(
        true,
        clientSecret,
        bridgeParams(params),
        nativeClient
      )
    );
    return payload(result, 'paymentIntent', 'Missing PaymentIntent');
  });
}

export async function collectBankAccountForSetup(
  client: StripeClient,
  clientSecret: string,
  params: CollectBankAccountParams
): Promise<SetupIntent.Result> {
  assertBankAccountParams(params);
  return withEvents(params.onEvent, async () => {
    const result = await invoke(client, (sdk, nativeClient) =>
      sdk.collectBankAccount(
        false,
        clientSecret,
        bridgeParams(params),
        nativeClient
      )
    );
    return payload(result, 'setupIntent', 'Missing SetupIntent');
  });
}

export async function verifyMicrodepositsForPayment(
  client: StripeClient,
  clientSecret: string,
  params: VerifyMicrodepositsParams
): Promise<PaymentIntent.Result> {
  assertMicrodeposits(params);
  const result = await invoke(client, (sdk, nativeClient) =>
    sdk.verifyMicrodeposits(true, clientSecret, params, nativeClient)
  );
  return payload(result, 'paymentIntent', 'Missing PaymentIntent');
}

export async function verifyMicrodepositsForSetup(
  client: StripeClient,
  clientSecret: string,
  params: VerifyMicrodepositsParams
): Promise<SetupIntent.Result> {
  assertMicrodeposits(params);
  const result = await invoke(client, (sdk, nativeClient) =>
    sdk.verifyMicrodeposits(false, clientSecret, params, nativeClient)
  );
  return payload(result, 'setupIntent', 'Missing SetupIntent');
}

export async function setFinancialConnectionsForceNativeFlow(
  enabled: boolean
): Promise<void> {
  if (Platform.OS !== 'ios') {
    return;
  }
  await getNativeFinancialConnections().setFinancialConnectionsForceNativeFlow(
    enabled
  );
}
