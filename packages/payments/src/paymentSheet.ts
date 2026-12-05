import {
  DeviceEventEmitter,
  NativeEventEmitter,
  Platform,
  TurboModuleRegistry,
  type EmitterSubscription,
} from 'react-native';
import {
  FailedError,
  resolveClientArgs,
  stripeErrorFromNative,
  type StripeClient,
} from '@stripe/react-native-core';
import type {
  CreatePaymentSheetOptions,
  CustomPaymentMethodResult,
  FlowController,
  IntentConfiguration,
  IntentCreationCallbackParams,
  PaymentOptionDisplayData,
  PaymentSheetController,
  PaymentSheetLifecycle,
  PaymentSheetResult,
  PresentPaymentSheetOptions,
} from './types/paymentSheet';

const EMPTY_MERCHANT_DISPLAY_NAME =
  'merchantDisplayName cannot be empty or null.';
const INVALID_PAYMENT_INTENT_CLIENT_SECRET =
  '`secret` format does not match expected client secret formatting.';
const BOTH_CONFIRM_HANDLERS =
  'You must provide either `confirmHandler` or `confirmationTokenConfirmHandler`, but not both';
const CLIENT_SECRET_UPDATE =
  'update is not supported when the sheet was created with a client secret.';
const DESTROYED = 'This Payment Sheet has been destroyed.';
const MISSING_CLIENT_SECRET = 'Missing client secret';
const PAYMENT_INTENT_CLIENT_SECRET = /^pi_[^_]+_secret_[^_]+$/;

type NativeError = {
  code?: string;
  message?: string;
  localizedMessage?: string;
  declineCode?: string;
  stripeErrorCode?: string;
  type?: string;
};

type NativeEnvelope = {
  error?: NativeError;
  paymentOption?: PaymentOptionDisplayData;
} | null;

type NativeSdk = {
  initPaymentSheet(
    params: Record<string, unknown>,
    client?: ReturnType<typeof resolveClientArgs> | null
  ): Promise<NativeEnvelope>;
  presentPaymentSheet(
    options: PresentPaymentSheetOptions
  ): Promise<NativeEnvelope>;
  confirmPaymentSheetPayment(): Promise<NativeEnvelope>;
  resetPaymentSheetCustomer(): Promise<null>;
  intentCreationCallback(result: IntentCreationCallbackParams): Promise<void>;
  confirmationTokenCreationCallback(
    result: IntentCreationCallbackParams
  ): Promise<void>;
  customPaymentMethodResultCallback(
    result: CustomPaymentMethodResult
  ): Promise<void>;
  configureOrderTracking(
    orderTypeIdentifier: string,
    orderIdentifier: string,
    webServiceUrl: string,
    authenticationToken: string
  ): Promise<void>;
};

type ConfirmPayload = {
  paymentMethod: Parameters<
    NonNullable<IntentConfiguration['confirmHandler']>
  >[0];
  shouldSavePaymentMethod: boolean;
};

let iosSheetEmitter: InstanceType<typeof NativeEventEmitter> | null = null;

function sheetEmitter(): {
  addListener(
    event: string,
    handler: (payload: Record<string, unknown>) => void
  ): EmitterSubscription;
} {
  if (Platform.OS === 'ios') {
    if (iosSheetEmitter == null) {
      iosSheetEmitter = new NativeEventEmitter(
        TurboModuleRegistry.getEnforcing('StripePayments') as never
      );
    }
    return iosSheetEmitter as unknown as ReturnType<typeof sheetEmitter>;
  }
  return DeviceEventEmitter;
}

function nativeSdk(): NativeSdk {
  return TurboModuleRegistry.getEnforcing('StripePayments') as NativeSdk;
}

function assertSheetOptions(options: CreatePaymentSheetOptions): void {
  if (
    options.merchantDisplayName == null ||
    options.merchantDisplayName === ''
  ) {
    throw new FailedError(EMPTY_MERCHANT_DISPLAY_NAME);
  }
  const secret = options.paymentIntentClientSecret;
  if (
    typeof secret === 'string' &&
    secret.length > 0 &&
    !PAYMENT_INTENT_CLIENT_SECRET.test(secret)
  ) {
    throw new FailedError(INVALID_PAYMENT_INTENT_CLIENT_SECRET);
  }
  const intent = options.intent;
  if (
    typeof intent?.confirmHandler === 'function' &&
    typeof intent.confirmationTokenConfirmHandler === 'function'
  ) {
    throw new FailedError(BOTH_CONFIRM_HANDLERS);
  }
}

function nativeParams(
  options: CreatePaymentSheetOptions,
  customFlow: boolean
): Record<string, unknown> {
  const { intent, applePay, customPaymentMethodConfiguration, ...rest } =
    options;
  const params: Record<string, unknown> = { ...rest, customFlow };
  delete params.checkout;
  if (intent) {
    const {
      onConfirm,
      confirmHandler,
      confirmationTokenConfirmHandler,
      ...intentRest
    } = intent;
    const intentConfiguration: Record<string, unknown> = { ...intentRest };
    if (onConfirm || confirmHandler) {
      intentConfiguration.confirmHandler = true;
    } else if (confirmationTokenConfirmHandler) {
      intentConfiguration.confirmationTokenConfirmHandler = true;
    }
    params.intentConfiguration = intentConfiguration;
  }
  if (applePay) {
    const applePayRest = { ...applePay };
    delete applePayRest.setOrderTracking;
    params.applePay = applePayRest;
  }
  if (customPaymentMethodConfiguration) {
    const customRest = { ...customPaymentMethodConfiguration };
    delete customRest.confirmCustomPaymentMethodCallback;
    params.customPaymentMethodConfiguration = customRest;
  }
  return params;
}

function failedCallback(message: string): IntentCreationCallbackParams {
  return {
    error: {
      code: 'Failed',
      message,
      localizedMessage: message,
    },
  };
}

async function deliverClientSecret(
  sdk: NativeSdk,
  pending: Promise<{ clientSecret: string }>
): Promise<void> {
  try {
    const result = await pending;
    if (result?.clientSecret) {
      await sdk.intentCreationCallback({ clientSecret: result.clientSecret });
      return;
    }
    await sdk.intentCreationCallback(failedCallback(MISSING_CLIENT_SECRET));
  } catch (caught) {
    const message =
      caught instanceof Error ? caught.message : 'The operation failed';
    await sdk.intentCreationCallback(failedCallback(message));
  }
}

function bindListeners(
  sdk: NativeSdk,
  options: CreatePaymentSheetOptions
): EmitterSubscription[] {
  const emitter = sheetEmitter();
  const subscriptions: EmitterSubscription[] = [];
  const intent = options.intent;
  if (intent?.onConfirm) {
    const onConfirm = intent.onConfirm;
    subscriptions.push(
      emitter.addListener('onConfirmHandlerCallback', (payload) => {
        const event = payload as unknown as ConfirmPayload;
        void deliverClientSecret(
          sdk,
          onConfirm({
            type: 'paymentMethod',
            paymentMethod: event.paymentMethod,
            shouldSavePaymentMethod: Boolean(event.shouldSavePaymentMethod),
          })
        );
      })
    );
  } else if (intent?.confirmHandler) {
    const confirmHandler = intent.confirmHandler;
    subscriptions.push(
      emitter.addListener('onConfirmHandlerCallback', (payload) => {
        const event = payload as unknown as ConfirmPayload;
        confirmHandler(
          event.paymentMethod,
          Boolean(event.shouldSavePaymentMethod),
          (result) => {
            void sdk.intentCreationCallback(result);
          }
        );
      })
    );
  } else if (intent?.confirmationTokenConfirmHandler) {
    const confirmationTokenConfirmHandler =
      intent.confirmationTokenConfirmHandler;
    subscriptions.push(
      emitter.addListener('onConfirmationTokenHandlerCallback', (payload) => {
        confirmationTokenConfirmHandler(
          payload.confirmationToken as Record<string, unknown>,
          (result) => {
            void sdk.confirmationTokenCreationCallback(result);
          }
        );
      })
    );
  }

  const confirmCustom =
    options.customPaymentMethodConfiguration
      ?.confirmCustomPaymentMethodCallback;
  if (confirmCustom) {
    subscriptions.push(
      emitter.addListener(
        'onCustomPaymentMethodConfirmHandlerCallback',
        (payload) => {
          confirmCustom(
            (payload.customPaymentMethod ?? {}) as Record<string, unknown>,
            (payload.billingDetails ?? null) as Record<string, unknown> | null,
            (result) => {
              void sdk.customPaymentMethodResultCallback(result);
            }
          );
        }
      )
    );
  }

  const setOrderTracking = options.applePay?.setOrderTracking;
  if (setOrderTracking) {
    subscriptions.push(
      emitter.addListener('onOrderTrackingCallback', () => {
        setOrderTracking(
          (
            orderTypeIdentifier,
            orderIdentifier,
            webServiceUrl,
            authenticationToken
          ) => {
            void sdk.configureOrderTracking(
              orderTypeIdentifier,
              orderIdentifier,
              webServiceUrl,
              authenticationToken
            );
          }
        );
      })
    );
  }
  return subscriptions;
}

function warnMissingReturnURL(
  apiName: string,
  options: CreatePaymentSheetOptions
): void {
  if (Platform.OS === 'ios' && !options.returnURL) {
    console.warn(
      `[@stripe/react-native-payments] You have not provided the 'returnURL' field to '${apiName}', so payment methods that require redirects will not be shown in your iOS Payment Sheet. Visit https://stripe.com/docs/payments/accept-a-payment?platform=react-native&ui=payment-sheet#react-native-set-up-return-url to learn more.`
    );
  }
}

async function callNative<T>(
  call: (
    sdk: NativeSdk,
    nativeClient: ReturnType<typeof resolveClientArgs>
  ) => Promise<T>,
  client: StripeClient
): Promise<T> {
  try {
    return await call(nativeSdk(), resolveClientArgs(client));
  } catch (error) {
    throw stripeErrorFromNative(error);
  }
}

function toSheetResult(result: NativeEnvelope): PaymentSheetResult {
  if (result?.error) {
    const error = stripeErrorFromNative(result);
    if (error.code === 'Canceled') {
      return { status: 'canceled' };
    }
    return { status: 'failed', error };
  }
  if (result?.paymentOption) {
    return { status: 'selected', paymentOption: result.paymentOption };
  }
  return { status: 'completed' };
}

async function initNative(
  client: StripeClient,
  options: CreatePaymentSheetOptions,
  customFlow: boolean,
  apiName: string
): Promise<PaymentOptionDisplayData | undefined> {
  assertSheetOptions(options);
  warnMissingReturnURL(apiName, options);
  const result = await callNative(
    (sdk, nativeClient) =>
      sdk.initPaymentSheet(nativeParams(options, customFlow), nativeClient),
    client
  );
  if (result?.error) {
    throw stripeErrorFromNative(result);
  }
  return result?.paymentOption;
}

function createController(
  client: StripeClient,
  options: CreatePaymentSheetOptions,
  customFlow: boolean,
  apiName: string,
  initialPaymentOption: PaymentOptionDisplayData | undefined
): PaymentSheetController | FlowController {
  let status: PaymentSheetLifecycle = 'ready';
  let current = options;
  let paymentOption = initialPaymentOption;
  let subscriptions = bindListeners(nativeSdk(), current);
  let updateGeneration = 0;

  function clearListeners(): void {
    subscriptions.forEach((subscription) => subscription.remove());
    subscriptions = [];
  }

  function requireLive(): void {
    if (status === 'destroyed') {
      throw new FailedError(DESTROYED);
    }
  }

  const present: FlowController['present'] = async (presentOptions?) => {
    requireLive();
    status = 'presenting';
    try {
      const result = await callNative(
        (sdk) => sdk.presentPaymentSheet(presentOptions ?? {}),
        client
      );
      const mapped = toSheetResult(result);
      if (mapped.status === 'selected') {
        paymentOption = mapped.paymentOption;
      }
      return mapped;
    } finally {
      if (status === 'presenting') {
        status = 'ready';
      }
    }
  };

  const update: FlowController['update'] = async (patch) => {
    requireLive();
    if (current.intent == null) {
      throw new FailedError(CLIENT_SECRET_UPDATE);
    }
    const generation = ++updateGeneration;
    const next: CreatePaymentSheetOptions = {
      ...current,
      intent: {
        ...current.intent,
        ...patch,
        mode: {
          ...current.intent.mode,
          ...(patch.mode ?? {}),
        },
      },
    };
    try {
      await initNative(client, next, customFlow, apiName);
    } catch {
      if (generation !== updateGeneration) {
        return 'canceled';
      }
      return 'failed';
    }
    if (generation !== updateGeneration) {
      return 'canceled';
    }
    current = next;
    clearListeners();
    subscriptions = bindListeners(nativeSdk(), current);
    return 'succeeded';
  };

  const confirm: FlowController['confirm'] = async () => {
    requireLive();
    const result = await callNative(
      (sdk) => sdk.confirmPaymentSheetPayment(),
      client
    );
    return toSheetResult(result);
  };

  const destroy: FlowController['destroy'] = async () => {
    if (status === 'destroyed') {
      return;
    }
    status = 'destroyed';
    clearListeners();
  };

  const sheet: PaymentSheetController = {
    get status() {
      return status;
    },
    present,
    update,
    destroy,
  };
  if (!customFlow) {
    return sheet;
  }
  const flow: FlowController = {
    get status() {
      return status;
    },
    get paymentOption() {
      return paymentOption;
    },
    present,
    update,
    confirm,
    destroy,
  };
  return flow;
}

export async function createPaymentSheet(
  client: StripeClient,
  options: CreatePaymentSheetOptions
): Promise<PaymentSheetController> {
  const paymentOption = await initNative(
    client,
    options,
    false,
    'createPaymentSheet'
  );
  return createController(
    client,
    options,
    false,
    'createPaymentSheet',
    paymentOption
  );
}

export async function createFlowController(
  client: StripeClient,
  options: CreatePaymentSheetOptions
): Promise<FlowController> {
  const paymentOption = await initNative(
    client,
    options,
    true,
    'createFlowController'
  );
  return createController(
    client,
    options,
    true,
    'createFlowController',
    paymentOption
  ) as FlowController;
}

export async function resetPaymentSheetCustomer(): Promise<void> {
  try {
    const result = (await nativeSdk().resetPaymentSheetCustomer()) as unknown;
    if (result && typeof result === 'object' && 'error' in result) {
      throw stripeErrorFromNative(result);
    }
  } catch (error) {
    throw stripeErrorFromNative(error);
  }
}
