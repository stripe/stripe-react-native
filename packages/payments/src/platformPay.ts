import { Platform, TurboModuleRegistry } from 'react-native';
import {
  FailedError,
  resolveClientArgs,
  stripeErrorFromNative,
  type StripeClient,
} from '@stripe/react-native-core';
import type { Result as PaymentMethod } from './types/paymentMethod';
import type { IntentConfiguration } from './types/paymentSheet';
import { Status as PaymentIntentStatus } from './types/paymentIntent';
import { Status as SetupIntentStatus } from './types/setupIntent';
import type {
  CartSummaryItem,
  GooglePayBaseParams,
  PaymentMethodParams,
  ShippingContact,
  ShippingMethod,
} from './types/platformPay';
import type {
  CreatePlatformPayOptions,
  PlatformPayController,
  PlatformPayLifecycle,
  PlatformPayPaymentMethod,
  PlatformPayResult,
  PresentPlatformPayOptions,
} from './types/platformPayApi';

const BOTH_CONFIRM_HANDLERS =
  'You must provide either `confirmHandler` or `confirmationTokenConfirmHandler`, but not both';
const TOKEN_HANDLER =
  'Platform Pay does not support confirmationTokenConfirmHandler.';
const MISSING_HANDLER =
  'Platform Pay intent requires onConfirm or confirmHandler.';
const MISSING_WALLET = 'Platform Pay requires applePay or googlePay.';
const MISSING_INTENT =
  'Platform Pay requires an intent, a PaymentIntent client secret, or a SetupIntent client secret.';
const ONE_INTENT =
  'Platform Pay accepts only one of intent, paymentIntentClientSecret, or setupIntentClientSecret.';
const MISSING_APPLE_PAY = 'You must provide the `applePay` parameter.';
const MISSING_GOOGLE_PAY = 'You must provide the `googlePay` parameter.';
const APPLE_IN_PROGRESS = 'Apple Pay is already in progress';
const GOOGLE_IN_PROGRESS = 'A Google Pay request is already in progress.';
const DESTROYED = 'This Platform Pay has been destroyed.';
const MISSING_CLIENT_SECRET = 'Missing client secret';
const MISSING_PAYMENT_METHOD = 'Missing PaymentMethod';

type NativeSdk = {
  isPlatformPaySupported(params: Record<string, unknown>): Promise<boolean>;
  confirmPlatformPay(
    clientSecret: string,
    params: Record<string, unknown>,
    isPaymentIntent: boolean,
    client?: ReturnType<typeof resolveClientArgs> | null
  ): Promise<unknown>;
  createPlatformPayPaymentMethod(
    params: Record<string, unknown>,
    usesDeprecatedTokenFlow: boolean,
    client?: ReturnType<typeof resolveClientArgs> | null
  ): Promise<unknown>;
  updatePlatformPaySheet(
    summaryItems: ReadonlyArray<CartSummaryItem>,
    shippingMethods: ReadonlyArray<ShippingMethod>,
    errors: ReadonlyArray<unknown>
  ): Promise<unknown>;
  dismissPlatformPay(): Promise<boolean>;
  openApplePaySetup(): Promise<unknown>;
  confirmPayment(
    clientSecret: string,
    params: Record<string, unknown>,
    options: Record<string, unknown>,
    client?: ReturnType<typeof resolveClientArgs> | null
  ): Promise<unknown>;
  confirmSetupIntent(
    clientSecret: string,
    params: Record<string, unknown>,
    options: Record<string, unknown>,
    client?: ReturnType<typeof resolveClientArgs> | null
  ): Promise<unknown>;
  handleNextAction(
    clientSecret: string,
    returnURL: string | null,
    client?: ReturnType<typeof resolveClientArgs> | null
  ): Promise<unknown>;
  handleNextActionForSetup(
    clientSecret: string,
    returnURL: string | null,
    client?: ReturnType<typeof resolveClientArgs> | null
  ): Promise<unknown>;
};

type WalletParams = {
  applePay?: Record<string, unknown>;
  googlePay?: Record<string, unknown>;
};

function nativeSdk(): NativeSdk {
  return TurboModuleRegistry.getEnforcing('StripePayments') as NativeSdk;
}

async function callNative<T>(call: (sdk: NativeSdk) => Promise<T>): Promise<T> {
  try {
    return await call(nativeSdk());
  } catch (error) {
    throw stripeErrorFromNative(error);
  }
}

function hasText(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function readNativeError(result: unknown): unknown {
  if (typeof result !== 'object' || result == null) {
    return null;
  }
  if (!('error' in result)) {
    return null;
  }
  const error = (result as { error?: unknown }).error;
  if (error == null) {
    return null;
  }
  return error;
}

function resultFromNative(result: unknown): PlatformPayResult {
  const nativeError = readNativeError(result);
  if (nativeError == null) {
    return { status: 'completed' };
  }
  const error = stripeErrorFromNative({ error: nativeError });
  if (error.code === 'Canceled') {
    return { status: 'canceled' };
  }
  return { status: 'failed', error };
}

function failureResult(caught: unknown): PlatformPayResult {
  const error = stripeErrorFromNative(caught);
  if (error.code === 'Canceled') {
    return { status: 'canceled' };
  }
  return { status: 'failed', error };
}

function assertPlatformPayOptions(options: CreatePlatformPayOptions): void {
  if (options.applePay == null && options.googlePay == null) {
    throw new FailedError(MISSING_WALLET);
  }
  const secrets =
    Number(options.intent != null) +
    Number(hasText(options.paymentIntentClientSecret)) +
    Number(hasText(options.setupIntentClientSecret));
  if (secrets !== 1) {
    throw new FailedError(secrets === 0 ? MISSING_INTENT : ONE_INTENT);
  }
  const intent = options.intent;
  if (intent == null) {
    return;
  }
  const hasConfirm = typeof intent.confirmHandler === 'function';
  const hasToken = typeof intent.confirmationTokenConfirmHandler === 'function';
  if (hasConfirm && hasToken) {
    throw new FailedError(BOTH_CONFIRM_HANDLERS);
  }
  if (hasToken) {
    throw new FailedError(TOKEN_HANDLER);
  }
  const hasOnConfirm = typeof intent.onConfirm === 'function';
  if (!hasOnConfirm && !hasConfirm) {
    throw new FailedError(MISSING_HANDLER);
  }
}

function mergeRecord(
  base: Record<string, unknown> | undefined,
  patch: Record<string, unknown> | undefined
): Record<string, unknown> | undefined {
  if (patch == null) {
    return base;
  }
  if (base == null) {
    return patch;
  }
  return { ...base, ...patch };
}

function walletParams(
  options: CreatePlatformPayOptions,
  present: PresentPlatformPayOptions | undefined
): WalletParams {
  const applePay = mergeRecord(
    options.applePay as Record<string, unknown> | undefined,
    present == null
      ? undefined
      : (present.applePay as Record<string, unknown> | undefined)
  );
  const googlePay = mergeRecord(
    options.googlePay as Record<string, unknown> | undefined,
    present == null
      ? undefined
      : (present.googlePay as Record<string, unknown> | undefined)
  );
  const params: WalletParams = {};
  if (applePay != null) {
    params.applePay = applePay;
  }
  if (googlePay != null) {
    params.googlePay = googlePay;
  }
  return params;
}

function missingWallet(params: WalletParams): string | null {
  if (Platform.OS === 'ios' && params.applePay == null) {
    return MISSING_APPLE_PAY;
  }
  if (Platform.OS === 'android' && params.googlePay == null) {
    return MISSING_GOOGLE_PAY;
  }
  return null;
}

function supportParams(
  googlePay: GooglePayBaseParams | undefined
): Record<string, unknown> {
  if (Platform.OS !== 'android' || googlePay == null) {
    return {};
  }
  const googlePayParams: {
    testEnv: boolean;
    existingPaymentMethodRequired?: boolean;
  } = { testEnv: googlePay.testEnv };
  if (typeof googlePay.existingPaymentMethodRequired === 'boolean') {
    googlePayParams.existingPaymentMethodRequired =
      googlePay.existingPaymentMethodRequired;
  }
  return { googlePay: googlePayParams };
}

function inProgressMessage(): string {
  if (Platform.OS === 'android') {
    return GOOGLE_IN_PROGRESS;
  }
  return APPLE_IN_PROGRESS;
}

function confirmOptions(
  options: CreatePlatformPayOptions
): Record<string, unknown> {
  if (options.returnURL == null) {
    return {};
  }
  return { returnURL: options.returnURL };
}

function intentStatus(
  result: unknown,
  key: 'paymentIntent' | 'setupIntent'
): string | null {
  if (typeof result !== 'object' || result == null || !(key in result)) {
    return null;
  }
  const intent = (result as Record<string, unknown>)[key];
  if (typeof intent !== 'object' || intent == null || !('status' in intent)) {
    return null;
  }
  const status = (intent as { status?: unknown }).status;
  return typeof status === 'string' ? status : null;
}

function cardConfirmParams(paymentMethodId: string): Record<string, unknown> {
  return {
    paymentMethodType: 'Card',
    paymentMethodData: { paymentMethodId },
  };
}

function requirePaymentMethodId(paymentMethod: PaymentMethod): string {
  if (typeof paymentMethod.id === 'string' && paymentMethod.id.length > 0) {
    return paymentMethod.id;
  }
  throw new FailedError(MISSING_PAYMENT_METHOD);
}

async function clientSecretFromIntent(
  intent: IntentConfiguration,
  paymentMethod: PaymentMethod
): Promise<string> {
  if (typeof intent.onConfirm === 'function') {
    const resolved = await intent.onConfirm({
      type: 'paymentMethod',
      paymentMethod,
      shouldSavePaymentMethod: false,
    });
    if (resolved != null && hasText(resolved.clientSecret)) {
      return resolved.clientSecret;
    }
    throw new FailedError(MISSING_CLIENT_SECRET);
  }
  const confirmHandler = intent.confirmHandler as NonNullable<
    IntentConfiguration['confirmHandler']
  >;
  return await new Promise<string>((resolve, reject) => {
    confirmHandler(paymentMethod, false, (callbackResult) => {
      const secret =
        callbackResult == null ? undefined : callbackResult.clientSecret;
      if (hasText(secret)) {
        resolve(secret);
        return;
      }
      const message =
        callbackResult == null || callbackResult.error == null
          ? undefined
          : callbackResult.error.message;
      reject(
        new FailedError(hasText(message) ? message : MISSING_CLIENT_SECRET)
      );
    });
  });
}

function readPaymentMethod(result: unknown): PaymentMethod | null {
  if (
    typeof result !== 'object' ||
    result == null ||
    !('paymentMethod' in result)
  ) {
    return null;
  }
  const paymentMethod = (result as { paymentMethod?: unknown }).paymentMethod;
  if (typeof paymentMethod !== 'object' || paymentMethod == null) {
    return null;
  }
  return paymentMethod as PaymentMethod;
}

function readShippingContact(result: unknown): ShippingContact | undefined {
  if (
    typeof result !== 'object' ||
    result == null ||
    !('shippingContact' in result)
  ) {
    return undefined;
  }
  const shippingContact = (result as { shippingContact?: unknown })
    .shippingContact;
  if (typeof shippingContact !== 'object' || shippingContact == null) {
    return undefined;
  }
  return shippingContact as ShippingContact;
}

export async function createPlatformPayPaymentMethod(
  client: StripeClient,
  params: PaymentMethodParams
): Promise<PlatformPayPaymentMethod> {
  const result = await callNative((sdk) =>
    sdk.createPlatformPayPaymentMethod(
      params as Record<string, unknown>,
      false,
      resolveClientArgs(client)
    )
  );
  const nativeError = readNativeError(result);
  if (nativeError != null) {
    throw stripeErrorFromNative({ error: nativeError });
  }
  const paymentMethod = readPaymentMethod(result);
  if (paymentMethod == null) {
    throw new FailedError(MISSING_PAYMENT_METHOD);
  }
  const shippingContact = readShippingContact(result);
  if (shippingContact != null) {
    return { paymentMethod, shippingContact };
  }
  return { paymentMethod };
}

export async function createPlatformPay(
  client: StripeClient,
  options: CreatePlatformPayOptions
): Promise<PlatformPayController> {
  assertPlatformPayOptions(options);
  let status: PlatformPayLifecycle = 'ready';
  let cartItems: CartSummaryItem[] = [];
  let shippingMethods: ShippingMethod[] = [];
  if (options.applePay != null) {
    if (options.applePay.cartItems != null) {
      cartItems = options.applePay.cartItems;
    }
    if (options.applePay.shippingMethods != null) {
      shippingMethods = options.applePay.shippingMethods;
    }
  }

  function requireLive(): void {
    if (status === 'destroyed') {
      throw new FailedError(DESTROYED);
    }
  }

  async function confirmWithSecret(
    clientSecret: string,
    isPaymentIntent: boolean,
    params: WalletParams
  ): Promise<PlatformPayResult> {
    const result = await callNative((sdk) =>
      sdk.confirmPlatformPay(
        clientSecret,
        params,
        isPaymentIntent,
        resolveClientArgs(client)
      )
    );
    return resultFromNative(result);
  }

  async function confirmDeferred(
    params: WalletParams
  ): Promise<PlatformPayResult> {
    const created = await callNative((sdk) =>
      sdk.createPlatformPayPaymentMethod(
        params,
        false,
        resolveClientArgs(client)
      )
    );
    if (readNativeError(created) != null) {
      return resultFromNative(created);
    }
    const paymentMethod = readPaymentMethod(created);
    if (paymentMethod == null) {
      return {
        status: 'failed',
        error: new FailedError(MISSING_PAYMENT_METHOD),
      };
    }
    const intent = options.intent as IntentConfiguration;
    let secret: string;
    try {
      secret = await clientSecretFromIntent(intent, paymentMethod);
    } catch (caught) {
      return failureResult(caught);
    }
    const confirmParams = cardConfirmParams(
      requirePaymentMethodId(paymentMethod)
    );
    const optionsForConfirm = confirmOptions(options);
    const nativeClient = resolveClientArgs(client);
    const payment = intent.mode.type === 'payment';
    const confirmed = payment
      ? await callNative((sdk) =>
          sdk.confirmPayment(
            secret,
            confirmParams,
            optionsForConfirm,
            nativeClient
          )
        )
      : await callNative((sdk) =>
          sdk.confirmSetupIntent(
            secret,
            confirmParams,
            optionsForConfirm,
            nativeClient
          )
        );
    if (readNativeError(confirmed) != null) {
      return resultFromNative(confirmed);
    }
    const confirmedStatus = intentStatus(
      confirmed,
      payment ? 'paymentIntent' : 'setupIntent'
    );
    const needsAction = payment
      ? confirmedStatus === PaymentIntentStatus.RequiresAction
      : confirmedStatus === SetupIntentStatus.RequiresAction;
    if (!needsAction) {
      return resultFromNative(confirmed);
    }
    const returnURL = options.returnURL ?? null;
    const next = payment
      ? await callNative((sdk) =>
          sdk.handleNextAction(secret, returnURL, nativeClient)
        )
      : await callNative((sdk) =>
          sdk.handleNextActionForSetup(secret, returnURL, nativeClient)
        );
    return resultFromNative(next);
  }

  const controller: PlatformPayController = {
    get status() {
      return status;
    },
    async isSupported() {
      requireLive();
      return callNative((sdk) =>
        sdk.isPlatformPaySupported(supportParams(options.googlePay))
      );
    },
    async present(presentOptions?) {
      requireLive();
      if (status === 'presenting') {
        throw new FailedError(inProgressMessage());
      }
      status = 'presenting';
      try {
        const params = walletParams(options, presentOptions);
        const missing = missingWallet(params);
        if (missing != null) {
          return { status: 'failed', error: new FailedError(missing) };
        }
        if (hasText(options.paymentIntentClientSecret)) {
          return await confirmWithSecret(
            options.paymentIntentClientSecret,
            true,
            params
          );
        }
        if (hasText(options.setupIntentClientSecret)) {
          return await confirmWithSecret(
            options.setupIntentClientSecret,
            false,
            params
          );
        }
        return await confirmDeferred(params);
      } catch (caught) {
        return failureResult(caught);
      } finally {
        if (status === 'presenting') {
          status = 'ready';
        }
      }
    },
    async update(patch) {
      requireLive();
      if (Platform.OS !== 'ios') {
        return;
      }
      const nextCart = patch.cartItems != null ? patch.cartItems : cartItems;
      const nextShipping =
        patch.shippingMethods != null ? patch.shippingMethods : shippingMethods;
      const result = await callNative((sdk) =>
        sdk.updatePlatformPaySheet(nextCart, nextShipping, [])
      );
      if (readNativeError(result) != null) {
        throw stripeErrorFromNative(result);
      }
      if (patch.cartItems != null) {
        cartItems = patch.cartItems;
      }
      if (patch.shippingMethods != null) {
        shippingMethods = patch.shippingMethods;
      }
    },
    async dismiss() {
      requireLive();
      if (Platform.OS !== 'ios') {
        return;
      }
      await callNative((sdk) => sdk.dismissPlatformPay());
    },
    async openSetup() {
      requireLive();
      if (Platform.OS !== 'ios') {
        return;
      }
      await callNative((sdk) => sdk.openApplePaySetup());
    },
    async destroy() {
      status = 'destroyed';
    },
  };
  return controller;
}
