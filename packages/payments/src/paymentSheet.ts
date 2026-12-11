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
  type StripeErrorPayload,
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
const SHEET_INACTIVE = 'This Payment Sheet is no longer active.';
const MISSING_CLIENT_SECRET = 'Missing client secret';
const MISSING_CLIENT = 'A StripeClient is required.';
const PAYMENT_INTENT_CLIENT_SECRET = /^pi_[^_]+_secret_[^_]+$/;

type SheetSession = {
  supersede: () => void;
};

let livePaymentSheet: SheetSession | null = null;
let paymentSurfaceSequence = 0;
// Native keeps retired controller ids across reloads, so each evaluation needs ids the last one could not mint.
const paymentControllerRuntime = Math.random().toString(36).slice(2);
let paymentControllerSequence = 0;
// High-water mark. A failed or stale create leaves this value in place.
let paymentSheetCreateSequence = 0;

function nextPaymentSurfaceId(): string {
  paymentSurfaceSequence += 1;
  return `payment-sheet-${paymentSurfaceSequence}`;
}

function nextPaymentControllerId(): string {
  paymentControllerSequence += 1;
  return `payment-sheet-controller-${paymentControllerRuntime}-${paymentControllerSequence}`;
}

function markPreviousSuperseded(): void {
  const previous = livePaymentSheet;
  livePaymentSheet = null;
  previous?.supersede();
}

function hasClientMismatch(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error != null &&
    'stripeErrorCode' in error &&
    (error as { stripeErrorCode?: unknown }).stripeErrorCode ===
      'client_mismatch'
  );
}

function clientArgs(
  client: StripeClient
): ReturnType<typeof resolveClientArgs> {
  if (client == null) {
    throw new FailedError(MISSING_CLIENT);
  }
  return resolveClientArgs(client);
}

function failureMessage(caught: unknown): string {
  return caught instanceof Error ? caught.message : 'The operation failed';
}

export type NativeEnvelope = {
  error?: StripeErrorPayload<'Failed' | 'Canceled' | 'Timeout'>;
  paymentOption?: PaymentOptionDisplayData;
};

export type PresentPaymentSheetNativeResult = NativeEnvelope & {
  didCancel?: boolean;
};

type NativeCallResult = NativeEnvelope | null;

type PresentCallResult = PresentPaymentSheetNativeResult | null;

type NativeSdk = {
  initPaymentSheet(
    params: Record<string, unknown>,
    client?: ReturnType<typeof resolveClientArgs> | null
  ): Promise<NativeCallResult>;
  presentPaymentSheet(
    options: PresentPaymentSheetOptions & { confirmSurfaceId: string }
  ): Promise<PresentCallResult>;
  confirmPaymentSheetPayment(options: {
    confirmSurfaceId: string;
  }): Promise<NativeCallResult>;
  resetPaymentSheetCustomer(): Promise<null>;
  intentCreationCallback(
    result: IntentCreationCallbackParams & { confirmRequestId: string }
  ): Promise<void>;
  confirmationTokenCreationCallback(
    result: IntentCreationCallbackParams & { confirmRequestId: string }
  ): Promise<void>;
  customPaymentMethodResultCallback(
    result: CustomPaymentMethodResult & { confirmSurfaceId: string }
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
  customFlow: boolean,
  confirmSurfaceId: string,
  controllerId: string
): Record<string, unknown> {
  const { intent, applePay, customPaymentMethodConfiguration, ...rest } =
    options;
  const params: Record<string, unknown> = {
    ...rest,
    customFlow,
    confirmSurfaceId,
    controllerId,
  };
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
    const applePayRest: Record<string, unknown> = { ...applePay };
    const hadOrderTracking = Boolean(applePay.setOrderTracking);
    delete applePayRest.setOrderTracking;
    if (hadOrderTracking) {
      applePayRest.setOrderTracking = true;
    }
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

function taggedCallback(
  result: IntentCreationCallbackParams,
  confirmRequestId: string
): IntentCreationCallbackParams & { confirmRequestId: string } {
  return { ...result, confirmRequestId };
}

// Recent retired ids only. A late native confirm for one of these still
// receives SHEET_INACTIVE; older ids are dropped so the set cannot grow
// without limit across a process lifetime.
const MAX_RETIRED_PAYMENT_SURFACES = 32;

const retiredPaymentSurfaces = new Set<string>();
let retiredPaymentSubs: EmitterSubscription[] | null = null;

function payloadSurface(
  payload: Record<string, unknown> | null | undefined
): string | null {
  return typeof payload?.confirmSurfaceId === 'string'
    ? payload.confirmSurfaceId
    : null;
}

function payloadRequest(payload: Record<string, unknown>): string | null {
  return typeof payload.confirmRequestId === 'string'
    ? payload.confirmRequestId
    : null;
}

function retiredRespondersAttached(): boolean {
  // Nothing clears these subscriptions. listenerCount includes every global
  // listener, so a non-null array is the only attachment signal.
  return retiredPaymentSubs != null;
}

function attachRetiredPaymentResponders(): void {
  if (retiredRespondersAttached()) {
    return;
  }
  const emitter = sheetEmitter();
  retiredPaymentSubs = [
    emitter.addListener('onConfirmHandlerCallback', (payload) => {
      const id = payloadSurface(payload);
      const confirmRequestId = payloadRequest(payload);
      if (
        id == null ||
        confirmRequestId == null ||
        !retiredPaymentSurfaces.has(id)
      ) {
        return;
      }
      void nativeSdk().intentCreationCallback(
        taggedCallback(failedCallback(SHEET_INACTIVE), confirmRequestId)
      );
    }),
    emitter.addListener('onConfirmationTokenHandlerCallback', (payload) => {
      const id = payloadSurface(payload);
      const confirmRequestId = payloadRequest(payload);
      if (
        id == null ||
        confirmRequestId == null ||
        !retiredPaymentSurfaces.has(id)
      ) {
        return;
      }
      void nativeSdk().confirmationTokenCreationCallback(
        taggedCallback(failedCallback(SHEET_INACTIVE), confirmRequestId)
      );
    }),
    emitter.addListener(
      'onCustomPaymentMethodConfirmHandlerCallback',
      (payload) => {
        const id = payloadSurface(payload);
        if (id == null || !retiredPaymentSurfaces.has(id)) {
          return;
        }
        void nativeSdk().customPaymentMethodResultCallback({
          status: 'failed',
          error: failedCallback(SHEET_INACTIVE).error?.message,
          confirmSurfaceId: id,
        });
      }
    ),
    emitter.addListener('onOrderTrackingCallback', (payload) => {
      const id = payloadSurface(payload);
      if (id == null || !retiredPaymentSurfaces.has(id)) {
        return;
      }
      void nativeSdk().configureOrderTracking('', '', '', '');
    }),
  ];
}

function retirePaymentSurface(confirmSurfaceId: string): void {
  retiredPaymentSurfaces.add(confirmSurfaceId);
  while (retiredPaymentSurfaces.size > MAX_RETIRED_PAYMENT_SURFACES) {
    const oldest = retiredPaymentSurfaces.values().next().value;
    if (typeof oldest !== 'string') {
      break;
    }
    retiredPaymentSurfaces.delete(oldest);
  }
  attachRetiredPaymentResponders();
}

async function deliverClientSecret(
  sdk: NativeSdk,
  pending: Promise<{ clientSecret: string }>,
  isCurrent: () => boolean,
  confirmRequestId: string
): Promise<void> {
  try {
    const result = await pending;
    if (!isCurrent()) {
      await sdk.intentCreationCallback(
        taggedCallback(failedCallback(SHEET_INACTIVE), confirmRequestId)
      );
      return;
    }
    if (result?.clientSecret) {
      await sdk.intentCreationCallback(
        taggedCallback({ clientSecret: result.clientSecret }, confirmRequestId)
      );
      return;
    }
    await sdk.intentCreationCallback(
      taggedCallback(failedCallback(MISSING_CLIENT_SECRET), confirmRequestId)
    );
  } catch (caught) {
    if (!isCurrent()) {
      await sdk.intentCreationCallback(
        taggedCallback(failedCallback(SHEET_INACTIVE), confirmRequestId)
      );
      return;
    }
    await sdk.intentCreationCallback(
      taggedCallback(failedCallback(failureMessage(caught)), confirmRequestId)
    );
  }
}

function bindListeners(
  sdk: NativeSdk,
  options: CreatePaymentSheetOptions,
  isCurrent: () => boolean,
  confirmSurfaceId: string
): EmitterSubscription[] {
  const emitter = sheetEmitter();
  const retained: EmitterSubscription[] = [];
  const retain = (
    event: string,
    handler: (payload: Record<string, unknown>) => void
  ): void => {
    retained.push(emitter.addListener(event, handler));
  };
  const intent = options.intent;
  if (intent?.onConfirm) {
    const onConfirm = intent.onConfirm;
    retain('onConfirmHandlerCallback', (payload) => {
      if (payload.confirmSurfaceId !== confirmSurfaceId) {
        return;
      }
      const confirmRequestId = payload.confirmRequestId;
      if (typeof confirmRequestId !== 'string') {
        return;
      }
      if (!isCurrent()) {
        void sdk.intentCreationCallback(
          taggedCallback(failedCallback(SHEET_INACTIVE), confirmRequestId)
        );
        return;
      }
      const event = payload as unknown as ConfirmPayload;
      let pending: Promise<{ clientSecret: string }>;
      try {
        pending = onConfirm({
          type: 'paymentMethod',
          paymentMethod: event.paymentMethod,
          shouldSavePaymentMethod: Boolean(event.shouldSavePaymentMethod),
        });
      } catch (caught) {
        void sdk.intentCreationCallback(
          taggedCallback(
            failedCallback(failureMessage(caught)),
            confirmRequestId
          )
        );
        return;
      }
      void deliverClientSecret(sdk, pending, isCurrent, confirmRequestId);
    });
  } else if (intent?.confirmHandler) {
    const confirmHandler = intent.confirmHandler;
    retain('onConfirmHandlerCallback', (payload) => {
      if (payload.confirmSurfaceId !== confirmSurfaceId) {
        return;
      }
      const confirmRequestId = payload.confirmRequestId;
      if (typeof confirmRequestId !== 'string') {
        return;
      }
      if (!isCurrent()) {
        void sdk.intentCreationCallback(
          taggedCallback(failedCallback(SHEET_INACTIVE), confirmRequestId)
        );
        return;
      }
      const event = payload as unknown as ConfirmPayload;
      try {
        confirmHandler(
          event.paymentMethod,
          Boolean(event.shouldSavePaymentMethod),
          (result) => {
            if (!isCurrent()) {
              void sdk.intentCreationCallback(
                taggedCallback(failedCallback(SHEET_INACTIVE), confirmRequestId)
              );
              return;
            }
            void sdk.intentCreationCallback(
              taggedCallback(result, confirmRequestId)
            );
          }
        );
      } catch (caught) {
        void sdk.intentCreationCallback(
          taggedCallback(
            failedCallback(failureMessage(caught)),
            confirmRequestId
          )
        );
      }
    });
  } else if (intent?.confirmationTokenConfirmHandler) {
    const confirmationTokenConfirmHandler =
      intent.confirmationTokenConfirmHandler;
    retain('onConfirmationTokenHandlerCallback', (payload) => {
      if (payload.confirmSurfaceId !== confirmSurfaceId) {
        return;
      }
      const confirmRequestId = payload.confirmRequestId;
      if (typeof confirmRequestId !== 'string') {
        return;
      }
      if (!isCurrent()) {
        void sdk.confirmationTokenCreationCallback(
          taggedCallback(failedCallback(SHEET_INACTIVE), confirmRequestId)
        );
        return;
      }
      try {
        confirmationTokenConfirmHandler(
          payload.confirmationToken as Record<string, unknown>,
          (result) => {
            if (!isCurrent()) {
              void sdk.confirmationTokenCreationCallback(
                taggedCallback(failedCallback(SHEET_INACTIVE), confirmRequestId)
              );
              return;
            }
            void sdk.confirmationTokenCreationCallback(
              taggedCallback(result, confirmRequestId)
            );
          }
        );
      } catch (caught) {
        void sdk.confirmationTokenCreationCallback(
          taggedCallback(
            failedCallback(failureMessage(caught)),
            confirmRequestId
          )
        );
      }
    });
  }

  const confirmCustom =
    options.customPaymentMethodConfiguration
      ?.confirmCustomPaymentMethodCallback;
  if (confirmCustom) {
    retain('onCustomPaymentMethodConfirmHandlerCallback', (payload) => {
      const eventSurface = payload.confirmSurfaceId;
      if (
        typeof eventSurface === 'string' &&
        eventSurface !== confirmSurfaceId
      ) {
        return;
      }
      if (!isCurrent()) {
        if (eventSurface !== confirmSurfaceId) {
          return;
        }
        void sdk.customPaymentMethodResultCallback({
          status: 'failed',
          error: failedCallback(SHEET_INACTIVE).error?.message,
          confirmSurfaceId,
        });
        return;
      }
      let answered = false;
      try {
        confirmCustom(
          (payload.customPaymentMethod ?? {}) as Record<string, unknown>,
          (payload.billingDetails ?? null) as Record<string, unknown> | null,
          (result) => {
            answered = true;
            if (!isCurrent()) {
              void sdk.customPaymentMethodResultCallback({
                status: 'failed',
                error: failedCallback(SHEET_INACTIVE).error?.message,
                confirmSurfaceId,
              });
              return;
            }
            void sdk.customPaymentMethodResultCallback({
              ...result,
              confirmSurfaceId,
            });
          }
        );
      } catch (caught) {
        if (!answered) {
          void sdk.customPaymentMethodResultCallback({
            status: 'failed',
            error: failureMessage(caught),
            confirmSurfaceId,
          });
        }
      }
    });
  }

  const setOrderTracking = options.applePay?.setOrderTracking;
  if (setOrderTracking) {
    retain('onOrderTrackingCallback', (payload) => {
      // One process-wide orderTrackingHandler. Answer only this confirmSurfaceId; an event without one has no owner.
      if (payloadSurface(payload) !== confirmSurfaceId) {
        return;
      }
      let answered = false;
      const answer = (
        orderTypeIdentifier: string,
        orderIdentifier: string,
        webServiceUrl: string,
        authenticationToken: string
      ): void => {
        if (answered) {
          return;
        }
        answered = true;
        void sdk.configureOrderTracking(
          orderTypeIdentifier,
          orderIdentifier,
          webServiceUrl,
          authenticationToken
        );
      };
      const release = (): void => answer('', '', '', '');
      try {
        const returned: unknown = setOrderTracking(
          (
            orderTypeIdentifier,
            orderIdentifier,
            webServiceUrl,
            authenticationToken
          ) => {
            if (!isCurrent()) {
              release();
              return;
            }
            answer(
              orderTypeIdentifier,
              orderIdentifier,
              webServiceUrl,
              authenticationToken
            );
          }
        );
        void Promise.resolve(returned).catch(release);
      } catch {
        release();
      }
    });
  }
  return retained;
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
    return await call(nativeSdk(), clientArgs(client));
  } catch (error) {
    throw stripeErrorFromNative(error);
  }
}

function toSheetResult(result: NativeCallResult): PaymentSheetResult {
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
  apiName: string,
  confirmSurfaceId: string,
  controllerId: string
): Promise<PaymentOptionDisplayData | undefined> {
  assertSheetOptions(options);
  warnMissingReturnURL(apiName, options);
  const result = await callNative(
    (sdk, nativeClient) =>
      sdk.initPaymentSheet(
        nativeParams(options, customFlow, confirmSurfaceId, controllerId),
        nativeClient
      ),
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
  initialPaymentOption: PaymentOptionDisplayData | undefined,
  confirmSurfaceId: string,
  controllerId: string
): PaymentSheetController | FlowController {
  let status: PaymentSheetLifecycle = 'ready';
  let current = options;
  let paymentOption = initialPaymentOption;
  let retained: EmitterSubscription[] = [];
  let updateGeneration = 0;

  function clearListeners(): void {
    retained.forEach((subscription) => subscription.remove());
    retained = [];
  }

  const session: SheetSession = {
    supersede: () => {
      if (status === 'destroyed') {
        return;
      }
      status = 'destroyed';
      retirePaymentSurface(confirmSurfaceId);
      clearListeners();
      if (livePaymentSheet === session) {
        livePaymentSheet = null;
      }
    },
  };
  livePaymentSheet = session;
  const isCurrent = (): boolean => livePaymentSheet === session;
  retained = bindListeners(nativeSdk(), current, isCurrent, confirmSurfaceId);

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
        (sdk) =>
          sdk.presentPaymentSheet({
            ...(presentOptions ?? {}),
            confirmSurfaceId,
          }),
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
    let returned: PaymentOptionDisplayData | undefined;
    try {
      returned = await initNative(
        client,
        next,
        customFlow,
        apiName,
        confirmSurfaceId,
        controllerId
      );
    } catch (error) {
      if (hasClientMismatch(error)) {
        throw error;
      }
      if (generation !== updateGeneration || !isCurrent()) {
        return 'canceled';
      }
      return 'failed';
    }
    if (generation !== updateGeneration || !isCurrent()) {
      return 'canceled';
    }
    paymentOption = returned;
    current = next;
    clearListeners();
    retained = bindListeners(nativeSdk(), current, isCurrent, confirmSurfaceId);
    return 'succeeded';
  };

  const confirm: FlowController['confirm'] = async () => {
    requireLive();
    const result = await callNative(
      (sdk) => sdk.confirmPaymentSheetPayment({ confirmSurfaceId }),
      client
    );
    return toSheetResult(result);
  };

  const destroy: FlowController['destroy'] = async () => {
    session.supersede();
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

async function createSheet(
  client: StripeClient,
  options: CreatePaymentSheetOptions,
  customFlow: false,
  apiName: string
): Promise<PaymentSheetController>;
async function createSheet(
  client: StripeClient,
  options: CreatePaymentSheetOptions,
  customFlow: true,
  apiName: string
): Promise<FlowController>;
async function createSheet(
  client: StripeClient,
  options: CreatePaymentSheetOptions,
  customFlow: boolean,
  apiName: string
): Promise<PaymentSheetController | FlowController> {
  assertSheetOptions(options);
  clientArgs(client);
  // Reserve a generation before init. The counter only increases, so a slower
  // create cannot become current after a newer create fails or finishes.
  const generation = ++paymentSheetCreateSequence;
  const confirmSurfaceId = nextPaymentSurfaceId();
  const controllerId = nextPaymentControllerId();
  let paymentOption: PaymentOptionDisplayData | undefined;
  try {
    paymentOption = await initNative(
      client,
      options,
      customFlow,
      apiName,
      confirmSurfaceId,
      controllerId
    );
  } catch (error) {
    if (hasClientMismatch(error)) {
      throw error;
    }
    if (generation !== paymentSheetCreateSequence) {
      throw new FailedError(SHEET_INACTIVE);
    }
    throw error;
  }
  // Only the high-water create may retire the previous controller.
  if (generation !== paymentSheetCreateSequence) {
    throw new FailedError(SHEET_INACTIVE);
  }
  markPreviousSuperseded();
  return createController(
    client,
    options,
    customFlow,
    apiName,
    paymentOption,
    confirmSurfaceId,
    controllerId
  );
}

export async function createPaymentSheet(
  client: StripeClient,
  options: CreatePaymentSheetOptions
): Promise<PaymentSheetController> {
  return createSheet(client, options, false, 'createPaymentSheet');
}

export async function createFlowController(
  client: StripeClient,
  options: CreatePaymentSheetOptions
): Promise<FlowController> {
  return createSheet(client, options, true, 'createFlowController');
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
