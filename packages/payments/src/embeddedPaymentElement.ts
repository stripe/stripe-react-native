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
  ConfirmHandler,
  IntentConfiguration,
  IntentCreationCallbackParams,
  PaymentOptionDisplayData,
  UpdateResult,
} from './types/paymentSheet';
import type {
  CreateEmbeddedPaymentElementOptions,
  EmbeddedPaymentElementController,
  EmbeddedPaymentElementLifecycle,
  EmbeddedPaymentElementResult,
  UseEmbeddedPaymentElementResult,
} from './types/embeddedPaymentElement';

const EMPTY_MERCHANT_DISPLAY_NAME =
  'merchantDisplayName cannot be empty or null.';
const BOTH_CONFIRM_HANDLERS =
  'You must provide either `confirmHandler` or `confirmationTokenConfirmHandler`, but not both';
const MISSING_INTENT =
  'Embedded Payment Element requires an intent configuration.';
const DESTROYED = 'This Embedded Payment Element has been destroyed.';
const EMBEDDED_INACTIVE = 'This Embedded Payment Element is no longer active.';
const MISSING_ANDROID_VIEW =
  'Unable to find Android embedded payment element view!';
const MISSING_CLIENT_SECRET = 'Missing client secret';
const MISSING_CLIENT = 'A StripeClient is required.';
const LOAD_FAILED = 'The operation failed';

type NativeSdk = {
  createEmbeddedPaymentElement(
    intentConfig: Record<string, unknown>,
    configuration: Record<string, unknown>,
    client?: ReturnType<typeof resolveClientArgs> | null
  ): Promise<unknown>;
  confirmEmbeddedPaymentElement(
    viewTag: number,
    confirmSurfaceId: string
  ): Promise<unknown>;
  updateEmbeddedPaymentElement(
    intentConfig: Record<string, unknown>
  ): Promise<unknown>;
  clearEmbeddedPaymentOption(
    viewTag: number,
    confirmSurfaceId: string | null
  ): Promise<void>;
  intentCreationCallback(
    result: IntentCreationCallbackParams & { confirmRequestId: string }
  ): Promise<void>;
  confirmationTokenCreationCallback(
    result: IntentCreationCallbackParams & { confirmRequestId: string }
  ): Promise<void>;
  customPaymentMethodResultCallback(result: {
    status: 'completed' | 'canceled' | 'failed';
    error?: string;
    confirmSurfaceId?: string;
  }): Promise<void>;
  configureOrderTracking(
    orderTypeIdentifier: string,
    orderIdentifier: string,
    webServiceUrl: string,
    authenticationToken: string
  ): Promise<void>;
};

type EmbeddedViewCommands = {
  confirm: () => void;
  update: (intentJson: string) => void;
  clear: () => void;
};

type ViewProps = {
  configuration: Record<string, unknown>;
  intentConfiguration: Record<string, unknown>;
  client: ReturnType<typeof resolveClientArgs> | null;
};

type ConfirmPayload = {
  paymentMethod: Parameters<ConfirmHandler>[0];
  shouldSavePaymentMethod: boolean;
};

type EmbeddedSession = {
  supersede: () => void;
};

let iosEmitter: InstanceType<typeof NativeEventEmitter> | null = null;
let liveIosEmbedded: EmbeddedSession | null = null;
let embeddedSurfaceSequence = 0;
let embeddedUpdateSequence = 0;
const viewProps = new WeakMap<EmbeddedPaymentElementController, ViewProps>();
const androidViews = new WeakMap<
  EmbeddedPaymentElementController,
  EmbeddedViewCommands
>();

function nextEmbeddedSurfaceId(): string {
  embeddedSurfaceSequence += 1;
  return `embedded-${embeddedSurfaceSequence}`;
}

function nextEmbeddedUpdateRequestId(): string {
  embeddedUpdateSequence += 1;
  return `update-${embeddedUpdateSequence}`;
}

// High-water mark. A failed or stale create leaves this value in place.
let iosEmbeddedCreateSequence = 0;

function reserveIosEmbeddedCreate(): number | null {
  if (Platform.OS !== 'ios') {
    return null;
  }
  iosEmbeddedCreateSequence += 1;
  return iosEmbeddedCreateSequence;
}

function supersedeIosEmbedded(): void {
  if (Platform.OS !== 'ios') {
    return;
  }
  const previous = liveIosEmbedded;
  liveIosEmbedded = null;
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
  return caught instanceof Error ? caught.message : LOAD_FAILED;
}

export function embeddedEmitter(): {
  addListener(
    event: string,
    handler: (payload: Record<string, unknown>) => void
  ): EmitterSubscription;
  listenerCount(event: string): number;
} {
  if (Platform.OS === 'ios') {
    if (iosEmitter == null) {
      iosEmitter = new NativeEventEmitter(
        TurboModuleRegistry.getEnforcing('StripePayments') as never
      );
    }
    return iosEmitter as unknown as ReturnType<typeof embeddedEmitter>;
  }
  return DeviceEventEmitter;
}

export function attachEmbeddedPaymentElementView(
  element: EmbeddedPaymentElementController | UseEmbeddedPaymentElementResult,
  commands: EmbeddedViewCommands
): () => void {
  const controller = controllerFrom(element);
  if (controller == null) {
    return () => undefined;
  }
  androidViews.set(controller, commands);
  return () => {
    if (androidViews.get(controller) === commands) {
      androidViews.delete(controller);
    }
  };
}

export function embeddedPaymentElementViewProps(
  element: EmbeddedPaymentElementController | UseEmbeddedPaymentElementResult
): ViewProps | null {
  const controller = controllerFrom(element);
  if (controller == null) {
    return null;
  }
  return viewProps.get(controller) ?? null;
}

export function subscribeEmbeddedLoadFailure(
  confirmSurfaceId: string | (() => string | null),
  handler: (error: Error) => void
): () => void {
  const surface =
    typeof confirmSurfaceId === 'function'
      ? confirmSurfaceId
      : () => confirmSurfaceId;
  const subscription = embeddedEmitter().addListener(
    'embeddedPaymentElementLoadingFailed',
    (payload) => {
      if (
        payload.confirmSurfaceId !== surface() ||
        payload.failureKind === 'update'
      ) {
        return;
      }
      handler(loadError(payload));
    }
  );
  return () => subscription.remove();
}

function controllerFrom(
  element: EmbeddedPaymentElementController | UseEmbeddedPaymentElementResult
): EmbeddedPaymentElementController | null {
  if ('controller' in element) {
    return element.controller;
  }
  return element;
}

function loadError(payload: Record<string, unknown>): FailedError {
  const message =
    typeof payload.message === 'string' ? payload.message : LOAD_FAILED;
  return new FailedError(message);
}

function nativeSdk(): NativeSdk {
  return TurboModuleRegistry.getEnforcing('StripePayments') as NativeSdk;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value == null) {
    return null;
  }
  return value as Record<string, unknown>;
}

function throwClientMismatch(value: unknown): void {
  const record = asRecord(value);
  if (record == null) {
    return;
  }
  const nested = asRecord(record.error);
  const code =
    typeof nested?.stripeErrorCode === 'string'
      ? nested.stripeErrorCode
      : record.stripeErrorCode;
  if (code === 'client_mismatch') {
    throw stripeErrorFromNative(value);
  }
}

function assertEmbeddedOptions(
  options: CreateEmbeddedPaymentElementOptions
): void {
  if (
    options.merchantDisplayName == null ||
    options.merchantDisplayName === ''
  ) {
    throw new FailedError(EMPTY_MERCHANT_DISPLAY_NAME);
  }
  if (options.intent == null) {
    throw new FailedError(MISSING_INTENT);
  }
  const intent = options.intent;
  if (
    typeof intent.confirmHandler === 'function' &&
    typeof intent.confirmationTokenConfirmHandler === 'function'
  ) {
    throw new FailedError(BOTH_CONFIRM_HANDLERS);
  }
}

function nativeIntent(intent: IntentConfiguration): Record<string, unknown> {
  const {
    onConfirm,
    confirmHandler,
    confirmationTokenConfirmHandler,
    ...rest
  } = intent;
  const intentConfiguration: Record<string, unknown> = { ...rest };
  if (onConfirm || confirmHandler) {
    intentConfiguration.confirmHandler = true;
  } else if (confirmationTokenConfirmHandler) {
    intentConfiguration.confirmationTokenConfirmHandler = true;
  }
  return intentConfiguration;
}

function nativeConfiguration(
  options: CreateEmbeddedPaymentElementOptions,
  confirmSurfaceId: string
): Record<string, unknown> {
  const {
    formSheetAction,
    rowSelectionBehavior,
    applePay,
    customPaymentMethodConfiguration,
    ...raw
  } = options;
  const params: Record<string, unknown> = { ...raw };
  delete params.intent;
  delete params.onPaymentOptionChange;
  delete params.checkout;
  if (formSheetAction) {
    params.formSheetAction = { type: formSheetAction.type };
  }
  if (rowSelectionBehavior) {
    params.rowSelectionBehavior = { type: rowSelectionBehavior.type };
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
  params.confirmSurfaceId = confirmSurfaceId;
  return params;
}

function taggedCallback(
  result: IntentCreationCallbackParams,
  confirmRequestId: string
): IntentCreationCallbackParams & { confirmRequestId: string } {
  return { ...result, confirmRequestId };
}

const MAX_RETIRED_EMBEDDED_SURFACES = 32;
const retiredEmbeddedSurfaces = new Set<string>();
let retiredEmbeddedSubs: EmitterSubscription[] = [];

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

function retiredEmbeddedRespondersLive(): boolean {
  // Nothing clears these subscriptions. listenerCount includes every global
  // listener, so a non-empty array is the only attachment signal.
  return retiredEmbeddedSubs.length > 0;
}

function attachRetiredEmbeddedResponders(): void {
  if (retiredEmbeddedSubs.length > 0) {
    return;
  }
  const emitter = embeddedEmitter();
  retiredEmbeddedSubs = [
    emitter.addListener('onConfirmHandlerCallback', (payload) => {
      const id = payloadSurface(payload);
      const confirmRequestId = payloadRequest(payload);
      if (
        id == null ||
        confirmRequestId == null ||
        !retiredEmbeddedSurfaces.has(id)
      ) {
        return;
      }
      void nativeSdk().intentCreationCallback(
        taggedCallback(failedCallback(EMBEDDED_INACTIVE), confirmRequestId)
      );
    }),
    emitter.addListener('onConfirmationTokenHandlerCallback', (payload) => {
      const id = payloadSurface(payload);
      const confirmRequestId = payloadRequest(payload);
      if (
        id == null ||
        confirmRequestId == null ||
        !retiredEmbeddedSurfaces.has(id)
      ) {
        return;
      }
      void nativeSdk().confirmationTokenCreationCallback(
        taggedCallback(failedCallback(EMBEDDED_INACTIVE), confirmRequestId)
      );
    }),
    emitter.addListener(
      'onCustomPaymentMethodConfirmHandlerCallback',
      (payload) => {
        const id = payloadSurface(payload);
        if (id == null || !retiredEmbeddedSurfaces.has(id)) {
          return;
        }
        void nativeSdk().customPaymentMethodResultCallback({
          status: 'failed',
          error: failedCallback(EMBEDDED_INACTIVE).error?.message,
          confirmSurfaceId: id,
        });
      }
    ),
    emitter.addListener('onOrderTrackingCallback', (payload) => {
      const id = payloadSurface(payload);
      if (id == null || !retiredEmbeddedSurfaces.has(id)) {
        return;
      }
      void nativeSdk().configureOrderTracking('', '', '', '');
    }),
  ];
}

function rememberRetiredEmbeddedSurface(confirmSurfaceId: string): void {
  retiredEmbeddedSurfaces.delete(confirmSurfaceId);
  retiredEmbeddedSurfaces.add(confirmSurfaceId);
  while (retiredEmbeddedSurfaces.size > MAX_RETIRED_EMBEDDED_SURFACES) {
    const oldest = retiredEmbeddedSurfaces.values().next().value;
    if (oldest == null) {
      break;
    }
    retiredEmbeddedSurfaces.delete(oldest);
  }
}

function retireEmbeddedSurface(confirmSurfaceId: string): void {
  if (retiredEmbeddedSurfaces.size === 0 || !retiredEmbeddedRespondersLive()) {
    retiredEmbeddedSubs = [];
    attachRetiredEmbeddedResponders();
  }
  rememberRetiredEmbeddedSurface(confirmSurfaceId);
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
  pending: Promise<{ clientSecret: string }>,
  isCurrent: () => boolean,
  confirmRequestId: string
): Promise<void> {
  try {
    const result = await pending;
    if (!isCurrent()) {
      await sdk.intentCreationCallback(
        taggedCallback(failedCallback(EMBEDDED_INACTIVE), confirmRequestId)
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
        taggedCallback(failedCallback(EMBEDDED_INACTIVE), confirmRequestId)
      );
      return;
    }
    await sdk.intentCreationCallback(
      taggedCallback(failedCallback(failureMessage(caught)), confirmRequestId)
    );
  }
}

function readPaymentOption(
  value: unknown
): PaymentOptionDisplayData | undefined {
  if (value == null) {
    return undefined;
  }
  return value as PaymentOptionDisplayData;
}

function toEmbeddedResult(value: unknown): EmbeddedPaymentElementResult {
  const record = asRecord(value);
  const status = record?.status;
  if (status === 'completed') {
    return { status: 'completed' };
  }
  if (status === 'canceled') {
    return { status: 'canceled' };
  }
  if (status === 'failed') {
    const error = record?.error;
    return {
      status: 'failed',
      error:
        typeof error === 'string'
          ? new FailedError(error)
          : error == null
            ? new FailedError('The operation failed')
            : stripeErrorFromNative(error),
    };
  }
  return {
    status: 'failed',
    error: new FailedError('The operation failed'),
  };
}

function toUpdateResult(value: unknown): UpdateResult {
  const record = asRecord(value);
  if (record?.error) {
    return 'failed';
  }
  if (record?.status === 'canceled') {
    return 'canceled';
  }
  if (record?.status === 'succeeded') {
    return 'succeeded';
  }
  return 'failed';
}

function warnMissingReturnURL(
  options: CreateEmbeddedPaymentElementOptions
): void {
  if (Platform.OS === 'ios' && !options.returnURL) {
    console.warn(
      `[@stripe/react-native-payments] You have not provided the 'returnURL' field to 'createEmbeddedPaymentElement', so payment methods that require redirects will not be shown in your iOS Embedded Payment Element. Visit https://stripe.com/docs/payments/accept-a-payment?platform=react-native&ui=payment-sheet#react-native-set-up-return-url to learn more.`
    );
  }
}

async function callNative<T>(call: (sdk: NativeSdk) => Promise<T>): Promise<T> {
  try {
    return await call(nativeSdk());
  } catch (error) {
    throw stripeErrorFromNative(error);
  }
}

function androidViewFor(
  controller: EmbeddedPaymentElementController
): EmbeddedViewCommands {
  const view = androidViews.get(controller);
  if (view == null) {
    throw new FailedError(MISSING_ANDROID_VIEW);
  }
  return view;
}

export function acceptsEmbeddedSurfaceEvent(
  payload: Record<string, unknown> | undefined,
  confirmSurfaceId: string
): boolean {
  const id = payload?.confirmSurfaceId;
  if (typeof id === 'string') {
    return id === confirmSurfaceId;
  }
  return Platform.OS !== 'android';
}

function acceptsEmbeddedCustomPaymentEvent(
  payload: Record<string, unknown> | undefined,
  confirmSurfaceId: string
): boolean {
  return payload?.confirmSurfaceId === confirmSurfaceId;
}

function customPaymentResult(
  result: {
    status: 'completed' | 'canceled' | 'failed';
    error?: string;
  },
  payload: Record<string, unknown>
): {
  status: 'completed' | 'canceled' | 'failed';
  error?: string;
  confirmSurfaceId?: string;
} {
  if (typeof payload.confirmSurfaceId !== 'string') {
    return result;
  }
  return { ...result, confirmSurfaceId: payload.confirmSurfaceId };
}

function waitForCommand(
  event: string,
  confirmSurfaceId: string,
  run: () => void
): Promise<unknown> {
  let subscription!: EmitterSubscription;
  const pending = new Promise<unknown>((resolve) => {
    subscription = embeddedEmitter().addListener(event, (payload) => {
      if (payload?.confirmSurfaceId !== confirmSurfaceId) {
        return;
      }
      subscription.remove();
      resolve(payload);
    });
  });
  try {
    run();
  } catch (error) {
    subscription.remove();
    throw error;
  }
  return pending;
}

type AndroidUpdateSettlement = {
  status: 'canceled';
  confirmSurfaceId: string;
};

type AndroidUpdateSettler = (payload: AndroidUpdateSettlement) => void;

function waitForAndroidUpdate(
  confirmSurfaceId: string,
  updateRequestId: string,
  pendingAndroidUpdates: Set<AndroidUpdateSettler>,
  run: () => void
): Promise<unknown> {
  let subscription!: EmitterSubscription;
  let settled = false;
  let settler!: AndroidUpdateSettler;
  const pending = new Promise<unknown>((resolve) => {
    const finish = (payload: unknown) => {
      if (settled) {
        return;
      }
      settled = true;
      subscription.remove();
      pendingAndroidUpdates.delete(settler);
      resolve(payload);
    };
    settler = (payload) => {
      finish(payload);
    };
    pendingAndroidUpdates.add(settler);
    subscription = embeddedEmitter().addListener(
      'embeddedPaymentElementUpdateComplete',
      (payload) => {
        if (
          payload?.confirmSurfaceId !== confirmSurfaceId ||
          payload?.updateRequestId !== updateRequestId
        ) {
          return;
        }
        finish(payload);
      }
    );
  });
  try {
    run();
  } catch (error) {
    if (!settled) {
      settled = true;
      subscription.remove();
      pendingAndroidUpdates.delete(settler);
    }
    throw error;
  }
  return pending;
}

export async function createEmbeddedPaymentElement(
  client: StripeClient,
  options: CreateEmbeddedPaymentElementOptions
): Promise<EmbeddedPaymentElementController> {
  assertEmbeddedOptions(options);
  const nativeClient = clientArgs(client);
  warnMissingReturnURL(options);
  const iosCreateGeneration = reserveIosEmbeddedCreate();
  const confirmSurfaceId = nextEmbeddedSurfaceId();
  const sdk = nativeSdk();
  let status: EmbeddedPaymentElementLifecycle = 'ready';
  let current = options;
  let paymentOption: PaymentOptionDisplayData | undefined;
  const acceptsCallbacks = { current: true };
  let bound = bindListeners(
    sdk,
    current,
    () => acceptsCallbacks.current,
    confirmSurfaceId,
    (option) => {
      paymentOption = option;
    }
  );
  let updateGeneration = 0;
  const pendingAndroidUpdates = new Set<AndroidUpdateSettler>();
  let failure: Error | null = null;
  const stopLoadWatch = subscribeEmbeddedLoadFailure(
    confirmSurfaceId,
    (error) => {
      failure = error;
    }
  );

  function dropBoundListeners(): void {
    dropSubscriptions(bound.lifecycle);
    dropSubscriptions(bound.confirms);
    bound = { lifecycle: [], confirms: [] };
  }

  try {
    const result = await callNative((native) =>
      native.createEmbeddedPaymentElement(
        nativeIntent(current.intent),
        nativeConfiguration(current, confirmSurfaceId),
        nativeClient
      )
    );
    if (failure) {
      throw failure;
    }
    const record = asRecord(result);
    if (record?.error) {
      throw stripeErrorFromNative(result);
    }
  } catch (error) {
    acceptsCallbacks.current = false;
    dropBoundListeners();
    throw error;
  } finally {
    stopLoadWatch();
  }

  // Only the high-water create may retire the previous controller.
  if (
    iosCreateGeneration != null &&
    iosCreateGeneration !== iosEmbeddedCreateSequence
  ) {
    acceptsCallbacks.current = false;
    dropBoundListeners();
    throw new FailedError(EMBEDDED_INACTIVE);
  }

  supersedeIosEmbedded();

  function clearListeners(): void {
    dropSubscriptions(bound.lifecycle);
    bound = { ...bound, lifecycle: [] };
  }

  function clearConfirmListeners(): void {
    dropSubscriptions(bound.confirms);
    bound = { ...bound, confirms: [] };
  }

  function requireLive(): void {
    if (status === 'destroyed') {
      throw new FailedError(DESTROYED);
    }
  }

  const session: EmbeddedSession = {
    supersede: () => {
      if (status === 'destroyed') {
        return;
      }
      acceptsCallbacks.current = false;
      status = 'destroyed';
      for (const settle of [...pendingAndroidUpdates]) {
        settle({ status: 'canceled', confirmSurfaceId });
      }
      retireEmbeddedSurface(confirmSurfaceId);
      clearListeners();
      clearConfirmListeners();
      if (liveIosEmbedded === session) {
        liveIosEmbedded = null;
      }
    },
  };

  async function nativeConfirm(): Promise<unknown> {
    if (Platform.OS === 'android') {
      const view = androidViewFor(controller);
      return waitForCommand(
        'embeddedPaymentElementFormSheetConfirmComplete',
        confirmSurfaceId,
        () => view.confirm()
      );
    }
    return callNative((native) =>
      native.confirmEmbeddedPaymentElement(-1, confirmSurfaceId)
    );
  }

  async function nativeUpdate(
    intent: Record<string, unknown>
  ): Promise<unknown> {
    if (Platform.OS === 'android') {
      const view = androidViewFor(controller);
      const updateRequestId = nextEmbeddedUpdateRequestId();
      return waitForAndroidUpdate(
        confirmSurfaceId,
        updateRequestId,
        pendingAndroidUpdates,
        () => view.update(JSON.stringify({ ...intent, updateRequestId }))
      );
    }
    return callNative((native) =>
      native.updateEmbeddedPaymentElement({
        ...intent,
        confirmSurfaceId,
      })
    );
  }

  const confirm: EmbeddedPaymentElementController['confirm'] = async () => {
    requireLive();
    status = 'confirming';
    try {
      return toEmbeddedResult(await nativeConfirm());
    } finally {
      if (status === 'confirming') {
        status = 'ready';
      }
    }
  };

  const update: EmbeddedPaymentElementController['update'] = async (patch) => {
    requireLive();
    const next: CreateEmbeddedPaymentElementOptions = {
      ...current,
      intent: {
        ...current.intent,
        ...patch,
        mode: {
          ...current.intent.mode,
          ...(patch?.mode ?? {}),
        },
      },
    };
    assertEmbeddedOptions(next);
    const generation = ++updateGeneration;
    try {
      const raw = await nativeUpdate(nativeIntent(next.intent));
      throwClientMismatch(raw);
      if (generation !== updateGeneration || status === 'destroyed') {
        return 'canceled';
      }
      const outcome = toUpdateResult(raw);
      if (outcome !== 'succeeded') {
        return outcome;
      }
      current = next;
      clearListeners();
      clearConfirmListeners();
      bound = bindListeners(
        sdk,
        current,
        () => acceptsCallbacks.current,
        confirmSurfaceId,
        (option) => {
          paymentOption = option;
        }
      );
      return 'succeeded';
    } catch (error) {
      if (hasClientMismatch(error)) {
        throw error;
      }
      if (generation !== updateGeneration || status === 'destroyed') {
        return 'canceled';
      }
      if (
        error instanceof FailedError &&
        error.message === MISSING_ANDROID_VIEW
      ) {
        throw error;
      }
      return 'failed';
    }
  };

  const clear: EmbeddedPaymentElementController['clear'] = async () => {
    requireLive();
    paymentOption = undefined;
    current.onPaymentOptionChange?.(null);
    if (Platform.OS === 'android') {
      androidViewFor(controller).clear();
      return;
    }
    await callNative((native) =>
      native.clearEmbeddedPaymentOption(-1, confirmSurfaceId)
    );
  };

  const destroy: EmbeddedPaymentElementController['destroy'] = async () => {
    session.supersede();
  };

  const controller: EmbeddedPaymentElementController = {
    get status() {
      return status;
    },
    get paymentOption() {
      return paymentOption;
    },
    confirm,
    update,
    clear,
    destroy,
  };
  viewProps.set(controller, {
    configuration: nativeConfiguration(current, confirmSurfaceId),
    intentConfiguration: { ...nativeIntent(current.intent), confirmSurfaceId },
    client: nativeClient,
  });
  if (Platform.OS === 'ios') {
    liveIosEmbedded = session;
  }
  return controller;
}

type BoundEmbeddedListeners = {
  lifecycle: EmitterSubscription[];
  confirms: EmitterSubscription[];
};

function dropSubscriptions(subscriptions: EmitterSubscription[]): void {
  subscriptions.forEach((subscription) => subscription.remove());
}

function bindListeners(
  sdk: NativeSdk,
  options: CreateEmbeddedPaymentElementOptions,
  isCurrent: () => boolean,
  confirmSurfaceId: string,
  onOption: (option: PaymentOptionDisplayData | undefined) => void
): BoundEmbeddedListeners {
  const emitter = embeddedEmitter();
  const lifecycle: EmitterSubscription[] = [];
  const confirms: EmitterSubscription[] = [];
  const listen = (
    event: string,
    handler: (payload: Record<string, unknown>) => void,
    bucket: EmitterSubscription[] = lifecycle
  ): void => {
    const answerWhenInactive = bucket === confirms;
    bucket.push(
      emitter.addListener(event, (payload) => {
        if (!answerWhenInactive && !isCurrent()) {
          return;
        }
        handler(payload);
      })
    );
  };
  const answerInactiveIntent = (confirmRequestId: string): void => {
    void sdk.intentCreationCallback(
      taggedCallback(failedCallback(EMBEDDED_INACTIVE), confirmRequestId)
    );
  };
  const answerInactiveToken = (confirmRequestId: string): void => {
    void sdk.confirmationTokenCreationCallback(
      taggedCallback(failedCallback(EMBEDDED_INACTIVE), confirmRequestId)
    );
  };
  const intent = options.intent;
  if (intent.onConfirm) {
    const onConfirm = intent.onConfirm;
    listen(
      'onConfirmHandlerCallback',
      (payload) => {
        if (payload.confirmSurfaceId !== confirmSurfaceId) {
          return;
        }
        const confirmRequestId = payload.confirmRequestId;
        if (typeof confirmRequestId !== 'string') {
          return;
        }
        if (!isCurrent()) {
          answerInactiveIntent(confirmRequestId);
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
      },
      confirms
    );
  } else if (intent.confirmHandler) {
    const confirmHandler = intent.confirmHandler;
    listen(
      'onConfirmHandlerCallback',
      (payload) => {
        if (payload.confirmSurfaceId !== confirmSurfaceId) {
          return;
        }
        const confirmRequestId = payload.confirmRequestId;
        if (typeof confirmRequestId !== 'string') {
          return;
        }
        if (!isCurrent()) {
          answerInactiveIntent(confirmRequestId);
          return;
        }
        const event = payload as unknown as ConfirmPayload;
        try {
          confirmHandler(
            event.paymentMethod,
            Boolean(event.shouldSavePaymentMethod),
            (result) => {
              if (!isCurrent()) {
                answerInactiveIntent(confirmRequestId);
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
      },
      confirms
    );
  } else if (intent.confirmationTokenConfirmHandler) {
    const confirmationTokenConfirmHandler =
      intent.confirmationTokenConfirmHandler;
    listen(
      'onConfirmationTokenHandlerCallback',
      (payload) => {
        if (payload.confirmSurfaceId !== confirmSurfaceId) {
          return;
        }
        const confirmRequestId = payload.confirmRequestId;
        if (typeof confirmRequestId !== 'string') {
          return;
        }
        if (!isCurrent()) {
          answerInactiveToken(confirmRequestId);
          return;
        }
        try {
          confirmationTokenConfirmHandler(
            payload.confirmationToken as Record<string, unknown>,
            (result) => {
              if (!isCurrent()) {
                answerInactiveToken(confirmRequestId);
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
      },
      confirms
    );
  }

  const confirmCustom =
    options.customPaymentMethodConfiguration
      ?.confirmCustomPaymentMethodCallback;
  if (confirmCustom) {
    listen(
      'onCustomPaymentMethodConfirmHandlerCallback',
      (payload) => {
        if (!acceptsEmbeddedCustomPaymentEvent(payload, confirmSurfaceId)) {
          return;
        }
        if (!isCurrent()) {
          void sdk.customPaymentMethodResultCallback(
            customPaymentResult(
              {
                status: 'failed',
                error: failedCallback(EMBEDDED_INACTIVE).error?.message,
              },
              payload
            )
          );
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
                void sdk.customPaymentMethodResultCallback(
                  customPaymentResult(
                    {
                      status: 'failed',
                      error: failedCallback(EMBEDDED_INACTIVE).error?.message,
                    },
                    payload
                  )
                );
                return;
              }
              void sdk.customPaymentMethodResultCallback(
                customPaymentResult(result, payload)
              );
            }
          );
        } catch (caught) {
          if (!answered) {
            void sdk.customPaymentMethodResultCallback(
              customPaymentResult(
                { status: 'failed', error: failureMessage(caught) },
                payload
              )
            );
          }
        }
      },
      confirms
    );
  }

  const setOrderTracking = options.applePay?.setOrderTracking;
  if (setOrderTracking) {
    listen(
      'onOrderTrackingCallback',
      (payload) => {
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
      },
      confirms
    );
  }

  if (options.formSheetAction?.type === 'confirm') {
    const onComplete = options.formSheetAction.onFormSheetConfirmComplete;
    if (onComplete) {
      listen('embeddedPaymentElementFormSheetConfirmComplete', (payload) => {
        if (payload.confirmSurfaceId !== confirmSurfaceId) {
          return;
        }
        onComplete(toEmbeddedResult(payload));
      });
    }
  }

  if (options.rowSelectionBehavior?.type === 'immediateAction') {
    const onSelect = options.rowSelectionBehavior.onSelectPaymentOption;
    if (onSelect) {
      listen('embeddedPaymentElementRowSelectionImmediateAction', (payload) => {
        if (!acceptsEmbeddedSurfaceEvent(payload, confirmSurfaceId)) {
          return;
        }
        onSelect();
      });
    }
  }

  listen('embeddedPaymentElementDidUpdatePaymentOption', (payload) => {
    if (!acceptsEmbeddedSurfaceEvent(payload, confirmSurfaceId)) {
      return;
    }
    const option = readPaymentOption(payload.paymentOption);
    onOption(option);
    options.onPaymentOptionChange?.(option ?? null);
  });
  return { lifecycle, confirms };
}
