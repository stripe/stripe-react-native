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
const MISSING_ANDROID_VIEW =
  'Unable to find Android embedded payment element view!';
const MISSING_CLIENT_SECRET = 'Missing client secret';
const LOAD_FAILED = 'The operation failed';

type NativeSdk = {
  createEmbeddedPaymentElement(
    intentConfig: Record<string, unknown>,
    configuration: Record<string, unknown>,
    client?: ReturnType<typeof resolveClientArgs> | null
  ): Promise<unknown>;
  confirmEmbeddedPaymentElement(viewTag: number): Promise<unknown>;
  updateEmbeddedPaymentElement(
    intentConfig: Record<string, unknown>
  ): Promise<unknown>;
  clearEmbeddedPaymentOption(viewTag: number): Promise<void>;
  intentCreationCallback(result: IntentCreationCallbackParams): Promise<void>;
  confirmationTokenCreationCallback(
    result: IntentCreationCallbackParams
  ): Promise<void>;
  customPaymentMethodResultCallback(result: {
    status: 'completed' | 'canceled' | 'failed';
    error?: string;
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

let iosEmitter: InstanceType<typeof NativeEventEmitter> | null = null;
let androidView: EmbeddedViewCommands | null = null;
let embeddedUpdatesInFlight = 0;
const viewProps = new WeakMap<EmbeddedPaymentElementController, ViewProps>();

export function embeddedEmitter(): {
  addListener(
    event: string,
    handler: (payload: Record<string, unknown>) => void
  ): EmitterSubscription;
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
  commands: EmbeddedViewCommands
): () => void {
  androidView = commands;
  return () => {
    if (androidView === commands) {
      androidView = null;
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
  handler: (error: Error) => void
): () => void {
  const subscription = embeddedEmitter().addListener(
    'embeddedPaymentElementLoadingFailed',
    (payload) => {
      if (embeddedUpdatesInFlight > 0) {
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
  options: CreateEmbeddedPaymentElementOptions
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
    const message = caught instanceof Error ? caught.message : LOAD_FAILED;
    await sdk.intentCreationCallback(failedCallback(message));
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

function androidViewOrThrow(): EmbeddedViewCommands {
  if (androidView == null) {
    throw new FailedError(MISSING_ANDROID_VIEW);
  }
  return androidView;
}

function waitForCommand(event: string, run: () => void): Promise<unknown> {
  let subscription!: EmitterSubscription;
  const pending = new Promise<unknown>((resolve) => {
    subscription = embeddedEmitter().addListener(event, (payload) => {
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

export async function createEmbeddedPaymentElement(
  client: StripeClient,
  options: CreateEmbeddedPaymentElementOptions
): Promise<EmbeddedPaymentElementController> {
  assertEmbeddedOptions(options);
  warnMissingReturnURL(options);
  const sdk = nativeSdk();
  let status: EmbeddedPaymentElementLifecycle = 'ready';
  let current = options;
  let paymentOption: PaymentOptionDisplayData | undefined;
  let subscriptions = bindListeners(sdk, current, (option) => {
    paymentOption = option;
  });
  let updateGeneration = 0;
  let failure: Error | null = null;
  const stopLoadWatch = subscribeEmbeddedLoadFailure((error) => {
    failure = error;
  });

  try {
    const result = await callNative((native) =>
      native.createEmbeddedPaymentElement(
        nativeIntent(current.intent),
        nativeConfiguration(current),
        resolveClientArgs(client)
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
    subscriptions.forEach((subscription) => subscription.remove());
    subscriptions = [];
    throw error;
  } finally {
    stopLoadWatch();
  }

  function clearListeners(): void {
    subscriptions.forEach((subscription) => subscription.remove());
    subscriptions = [];
  }

  function requireLive(): void {
    if (status === 'destroyed') {
      throw new FailedError(DESTROYED);
    }
  }

  async function nativeConfirm(): Promise<unknown> {
    if (Platform.OS === 'android') {
      const view = androidViewOrThrow();
      return waitForCommand(
        'embeddedPaymentElementFormSheetConfirmComplete',
        () => view.confirm()
      );
    }
    return callNative((native) => native.confirmEmbeddedPaymentElement(-1));
  }

  async function nativeUpdate(
    intent: Record<string, unknown>
  ): Promise<unknown> {
    if (Platform.OS === 'android') {
      const view = androidViewOrThrow();
      return waitForCommand('embeddedPaymentElementUpdateComplete', () =>
        view.update(JSON.stringify(intent))
      );
    }
    return callNative((native) => native.updateEmbeddedPaymentElement(intent));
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
    embeddedUpdatesInFlight += 1;
    try {
      const raw = await nativeUpdate(nativeIntent(next.intent));
      if (generation !== updateGeneration) {
        return 'canceled';
      }
      const outcome = toUpdateResult(raw);
      if (outcome !== 'succeeded') {
        return outcome;
      }
      current = next;
      viewProps.set(controller, {
        configuration: nativeConfiguration(current),
        intentConfiguration: nativeIntent(current.intent),
        client: resolveClientArgs(client),
      });
      clearListeners();
      subscriptions = bindListeners(sdk, current, (option) => {
        paymentOption = option;
      });
      return 'succeeded';
    } catch (error) {
      if (generation !== updateGeneration) {
        return 'canceled';
      }
      if (
        error instanceof FailedError &&
        error.message === MISSING_ANDROID_VIEW
      ) {
        throw error;
      }
      return 'failed';
    } finally {
      embeddedUpdatesInFlight -= 1;
    }
  };

  const clear: EmbeddedPaymentElementController['clear'] = async () => {
    requireLive();
    paymentOption = undefined;
    current.onPaymentOptionChange?.(null);
    if (Platform.OS === 'android') {
      androidViewOrThrow().clear();
      return;
    }
    await callNative((native) => native.clearEmbeddedPaymentOption(-1));
  };

  const destroy: EmbeddedPaymentElementController['destroy'] = async () => {
    if (status === 'destroyed') {
      return;
    }
    status = 'destroyed';
    clearListeners();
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
    configuration: nativeConfiguration(current),
    intentConfiguration: nativeIntent(current.intent),
    client: resolveClientArgs(client),
  });
  return controller;
}

function bindListeners(
  sdk: NativeSdk,
  options: CreateEmbeddedPaymentElementOptions,
  onOption: (option: PaymentOptionDisplayData | undefined) => void
): EmitterSubscription[] {
  const emitter = embeddedEmitter();
  const subscriptions: EmitterSubscription[] = [];
  const intent = options.intent;
  if (intent.onConfirm) {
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
  } else if (intent.confirmHandler) {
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
  } else if (intent.confirmationTokenConfirmHandler) {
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

  if (options.formSheetAction?.type === 'confirm') {
    const onComplete = options.formSheetAction.onFormSheetConfirmComplete;
    if (onComplete) {
      subscriptions.push(
        emitter.addListener(
          'embeddedPaymentElementFormSheetConfirmComplete',
          (payload) => {
            onComplete(toEmbeddedResult(payload));
          }
        )
      );
    }
  }

  if (options.rowSelectionBehavior?.type === 'immediateAction') {
    const onSelect = options.rowSelectionBehavior.onSelectPaymentOption;
    if (onSelect) {
      subscriptions.push(
        emitter.addListener(
          'embeddedPaymentElementRowSelectionImmediateAction',
          () => {
            onSelect();
          }
        )
      );
    }
  }

  subscriptions.push(
    emitter.addListener(
      'embeddedPaymentElementDidUpdatePaymentOption',
      (payload) => {
        const option = readPaymentOption(payload.paymentOption);
        onOption(option);
        options.onPaymentOptionChange?.(option ?? null);
      }
    )
  );
  return subscriptions;
}
