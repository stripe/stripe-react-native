import { Platform, TurboModuleRegistry } from 'react-native';
import {
  FailedError,
  StripeError,
  resolveClientArgs,
  stripeErrorFromNative,
  type StripeClient,
} from '@stripe/react-native-core';
import type { PaymentSheet } from '@stripe/stripe-react-native';
import type { Spec as NativeStripePaymentsSpec } from './specs/NativeStripePaymentsModule';
import { nativeIntentConfiguration } from './internal/nativeIntentConfiguration';
import type {
  CreateEmbeddedPaymentElementOptions,
  EmbeddedPaymentElementController,
  EmbeddedPaymentElementControllerStatus,
  EmbeddedPaymentElementResult,
  IntentConfiguration,
  PaymentOptionDisplayData,
  UpdateResult,
} from './types/embeddedPaymentElement';

export type {
  CreateEmbeddedPaymentElementOptions,
  EmbeddedFormSheetAction,
  EmbeddedPaymentElementController,
  EmbeddedPaymentElementControllerStatus,
  EmbeddedPaymentElementResult,
  EmbeddedRowSelectionBehavior,
  IntentConfiguration,
  PaymentOptionDisplayData,
  UpdateResult,
} from './types/embeddedPaymentElement';

const MISSING_CLIENT = 'A StripeClient is required.';
const DESTROYED =
  'This Embedded Payment Element was destroyed. Check the PaymentIntent or SetupIntent status before retrying.';
const ALREADY_CONFIRMING = 'A payment confirmation is already in progress.';
const RELOAD =
  'This Embedded Payment Element is no longer loaded. Load it again.';
const EMPTY_CONFIRM =
  'Embedded Payment Element returned no result. Check the PaymentIntent or SetupIntent status before retrying.';
const LATE_REQUEST = 'This Embedded Payment Element is no longer active.';
const ANDROID_VIEW_MISSING =
  'Unable to find the Android Embedded Payment Element view.';

type NativeView = {
  confirm: () => void;
  clearPaymentOption: () => void;
  update: (intentConfigurationJson: string) => void;
};

type EventSubscription = { remove: () => void };

type ConfirmWaiter = {
  resolve: (result: EmbeddedPaymentElementResult) => void;
};

type UpdateWaiter = {
  resolve: (result: UpdateResult) => void;
};

type Session = {
  confirmSurfaceId: string;
  client: StripeClient;
  options: CreateEmbeddedPaymentElementOptions;
  loadedIntent: IntentConfiguration;
  status: EmbeddedPaymentElementControllerStatus;
  paymentOption: PaymentOptionDisplayData | null;
  confirming: boolean;
  destroyed: boolean;
  nativeLoaded: boolean;
  height: number | undefined;
  loadError: Error | null;
  view: NativeView | null;
  confirmWaiter: ConfirmWaiter | null;
  updateWaiter: UpdateWaiter | null;
  updateRunning: boolean;
  pendingUpdate: {
    patch: Partial<IntentConfiguration> | undefined;
    resolve: (result: UpdateResult) => void;
  } | null;
  listeners: Set<() => void>;
};

const sessions = new Map<string, Session>();
let sharedSubscriptions: EventSubscription[] = [];
const runtimeKey = `${Date.now().toString(36)}${Math.random()
  .toString(36)
  .slice(2, 10)}`;
let nextElementId = 1;

function nativeSdk(): NativeStripePaymentsSpec {
  return TurboModuleRegistry.getEnforcing<NativeStripePaymentsSpec>(
    'StripePayments'
  );
}

function requireClient(client: StripeClient): void {
  if ((client as StripeClient | null | undefined) == null) {
    throw new FailedError(MISSING_CLIENT);
  }
}

function notify(session: Session): void {
  session.listeners.forEach((listener) => listener());
}

function failedResult(message: string): EmbeddedPaymentElementResult {
  return { status: 'failed', error: new FailedError(message) };
}

function toConfirmResult(result: unknown): EmbeddedPaymentElementResult {
  if (result == null) {
    return failedResult(EMPTY_CONFIRM);
  }
  if (typeof result === 'object' && result !== null && 'status' in result) {
    const status = (result as { status?: string }).status;
    if (status === 'completed' || status === 'canceled') {
      return { status };
    }
    if (status === 'failed') {
      const error = (result as { error?: unknown }).error;
      if (typeof error === 'string') {
        return failedResult(error);
      }
      if (error != null) {
        const mapped = stripeErrorFromNative({ error });
        return {
          status: 'failed',
          error:
            mapped instanceof StripeError
              ? mapped
              : new FailedError(mapped.message),
        };
      }
      return failedResult(EMPTY_CONFIRM);
    }
  }
  if (typeof result === 'object' && result !== null && 'error' in result) {
    const error = stripeErrorFromNative(result);
    if (error.code === 'Canceled') {
      return { status: 'canceled' };
    }
    return {
      status: 'failed',
      error:
        error instanceof StripeError ? error : new FailedError(error.message),
    };
  }
  return failedResult(EMPTY_CONFIRM);
}

function nativeConfiguration(session: Session): Record<string, unknown> {
  const {
    formSheetAction,
    rowSelectionBehavior,
    customPaymentMethodConfiguration,
    applePay,
    ...rest
  } = session.options;
  const configuration: Record<string, unknown> = {
    ...rest,
    confirmSurfaceId: session.confirmSurfaceId,
    paymentsTypedEvents: true,
    client: resolveClientArgs(session.client),
  };
  delete configuration.intent;
  delete configuration.onPaymentOptionChange;
  if (formSheetAction) {
    configuration.formSheetAction = { type: formSheetAction.type };
  }
  if (rowSelectionBehavior) {
    configuration.rowSelectionBehavior = { type: rowSelectionBehavior.type };
  }
  if (customPaymentMethodConfiguration) {
    configuration.customPaymentMethodConfiguration = {
      ...customPaymentMethodConfiguration,
      confirmCustomPaymentMethodCallback: true,
    };
  }
  if (applePay) {
    const applePayRest: Record<string, unknown> = { ...applePay };
    delete applePayRest.setOrderTracking;
    configuration.applePay = applePayRest;
  }
  return configuration;
}

function nativeIntent(
  session: Session,
  intent: IntentConfiguration
): Record<string, unknown> {
  return {
    ...nativeIntentConfiguration(intent),
    confirmSurfaceId: session.confirmSurfaceId,
    paymentsTypedEvents: true,
  };
}

function sessionForEvent(event: {
  sheetId?: string;
  confirmSurfaceId?: string;
}): Session | undefined {
  const id = event.sheetId ?? event.confirmSurfaceId;
  return id ? sessions.get(id) : undefined;
}

function bindSharedListeners(): void {
  sharedSubscriptions.forEach((subscription) => subscription.remove());
  sharedSubscriptions = [];
  const sdk = nativeSdk();

  sharedSubscriptions.push(
    sdk.onConfirmHandlerCallback((event) => {
      const session = sessions.get(event.sheetId);
      if (session) {
        handleConfirm(session, event).catch(() => undefined);
        return;
      }
      if (event.sheetId?.startsWith('embedded-')) {
        answerLateIntentRequest(event.requestId).catch(() => undefined);
      }
    })
  );
  sharedSubscriptions.push(
    sdk.onConfirmationTokenHandlerCallback((event) => {
      const session = sessions.get(event.sheetId);
      if (session) {
        handleConfirmationToken(session, event).catch(() => undefined);
        return;
      }
      if (event.sheetId?.startsWith('embedded-')) {
        answerLateConfirmationTokenRequest(event.requestId).catch(
          () => undefined
        );
      }
    })
  );
  sharedSubscriptions.push(
    sdk.onCustomPaymentMethodConfirmHandlerCallback((event) => {
      const session = sessions.get(event.sheetId);
      if (session) {
        handleCustomPaymentMethod(session, event).catch(() => undefined);
        return;
      }
      if (event.sheetId?.startsWith('embedded-')) {
        answerLateCustomPaymentMethodRequest(event.requestId).catch(
          () => undefined
        );
      }
    })
  );
  sharedSubscriptions.push(
    sdk.onEmbeddedPaymentElementDidUpdatePaymentOption((event) => {
      const session = sessionForEvent(event);
      if (!session || session.destroyed) {
        return;
      }
      const nextOption =
        (event.paymentOption as PaymentOptionDisplayData | null) ?? null;
      const unchanged = session.paymentOption == null && nextOption == null;
      session.paymentOption = nextOption;
      if (!unchanged) {
        session.options.onPaymentOptionChange?.(session.paymentOption);
      }
      notify(session);
    })
  );
  sharedSubscriptions.push(
    sdk.onEmbeddedPaymentElementDidUpdateHeight((event) => {
      const session = sessionForEvent(event);
      if (!session || session.destroyed) {
        return;
      }
      if (typeof event.height === 'number' && event.height > 0) {
        session.height = event.height;
        if (event.height > 1) {
          session.nativeLoaded = true;
          session.loadError = null;
        }
        notify(session);
      }
    })
  );
  sharedSubscriptions.push(
    sdk.onEmbeddedPaymentElementLoadingFailed((event) => {
      const session = sessionForEvent(event);
      if (!session || session.destroyed) {
        return;
      }
      session.loadError = new FailedError(
        typeof event.message === 'string' && event.message !== ''
          ? event.message
          : RELOAD
      );
      notify(session);
    })
  );
  sharedSubscriptions.push(
    sdk.onEmbeddedPaymentElementConfirmComplete((event) => {
      const session = sessionForEvent(event);
      if (!session) {
        return;
      }
      const result = toConfirmResult(event);
      const waiter = session.confirmWaiter;
      session.confirmWaiter = null;
      if (waiter) {
        waiter.resolve(result);
        return;
      }
      session.options.formSheetAction?.type === 'confirm' &&
        session.options.formSheetAction.onFormSheetConfirmComplete?.(result);
    })
  );
  sharedSubscriptions.push(
    sdk.onEmbeddedPaymentElementUpdateComplete((event) => {
      const session = sessionForEvent(event);
      if (!session) {
        return;
      }
      const status = event.status;
      const result: UpdateResult =
        status === 'succeeded' || status === 'canceled' || status === 'failed'
          ? status
          : 'failed';
      const waiter = session.updateWaiter;
      session.updateWaiter = null;
      waiter?.resolve(result);
    })
  );
  sharedSubscriptions.push(
    sdk.onEmbeddedPaymentElementRowSelectionImmediateAction((event) => {
      const session = sessionForEvent(event);
      if (!session || session.destroyed) {
        return;
      }
      if (session.options.rowSelectionBehavior?.type === 'immediateAction') {
        session.options.rowSelectionBehavior.onSelectPaymentOption?.();
      }
    })
  );
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message !== '') {
    return error.message;
  }
  return 'The operation failed';
}

function failedIntentError(message: string) {
  return {
    code: 'Failed' as const,
    message,
    localizedMessage: message,
  };
}

async function answerLateIntentRequest(requestId?: string): Promise<void> {
  await nativeSdk().intentCreationCallback({
    error: failedIntentError(LATE_REQUEST),
    ...(requestId ? { requestId } : {}),
  });
}

async function answerLateConfirmationTokenRequest(
  requestId?: string
): Promise<void> {
  await nativeSdk().confirmationTokenCreationCallback({
    error: failedIntentError(LATE_REQUEST),
    ...(requestId ? { requestId } : {}),
  });
}

async function answerLateCustomPaymentMethodRequest(
  requestId?: string
): Promise<void> {
  await nativeSdk().customPaymentMethodResultCallback({
    status: 'failed' as PaymentSheet.CustomPaymentMethodResultStatus,
    error: LATE_REQUEST,
    requestId: requestId ?? '',
  });
}

async function handleConfirm(
  session: Session,
  event: {
    requestId?: string;
    paymentMethod: unknown;
    shouldSavePaymentMethod: boolean;
  }
): Promise<void> {
  const requestId = event.requestId;
  try {
    const answer = await session.options.intent.onConfirm({
      type: 'paymentMethod',
      paymentMethod: event.paymentMethod as never,
      shouldSavePaymentMethod: event.shouldSavePaymentMethod,
    });
    if ('clientSecret' in answer && typeof answer.clientSecret === 'string') {
      await nativeSdk().intentCreationCallback({
        clientSecret: answer.clientSecret,
        ...(requestId ? { requestId } : {}),
      });
      return;
    }
    const message =
      'error' in answer && answer.error?.message
        ? answer.error.message
        : 'The operation failed';
    await nativeSdk().intentCreationCallback({
      error: failedIntentError(message),
      ...(requestId ? { requestId } : {}),
    });
  } catch (error) {
    await nativeSdk().intentCreationCallback({
      error: failedIntentError(errorMessage(error)),
      ...(requestId ? { requestId } : {}),
    });
  }
}

async function handleConfirmationToken(
  session: Session,
  event: { requestId?: string; confirmationToken: unknown }
): Promise<void> {
  const requestId = event.requestId;
  try {
    const answer = await session.options.intent.onConfirm({
      type: 'confirmationToken',
      confirmationToken: event.confirmationToken as never,
    });
    if ('clientSecret' in answer && typeof answer.clientSecret === 'string') {
      await nativeSdk().confirmationTokenCreationCallback({
        clientSecret: answer.clientSecret,
        ...(requestId ? { requestId } : {}),
      });
      return;
    }
    const message =
      'error' in answer && answer.error?.message
        ? answer.error.message
        : 'The operation failed';
    await nativeSdk().confirmationTokenCreationCallback({
      error: failedIntentError(message),
      ...(requestId ? { requestId } : {}),
    });
  } catch (error) {
    await nativeSdk().confirmationTokenCreationCallback({
      error: failedIntentError(errorMessage(error)),
      ...(requestId ? { requestId } : {}),
    });
  }
}

async function handleCustomPaymentMethod(
  session: Session,
  event: {
    requestId?: string;
    customPaymentMethod: unknown;
    billingDetails: unknown;
  }
): Promise<void> {
  const requestId = event.requestId ?? '';
  const callback =
    session.options.customPaymentMethodConfiguration
      ?.confirmCustomPaymentMethodCallback;
  if (!callback) {
    await nativeSdk().customPaymentMethodResultCallback({
      status: 'failed' as PaymentSheet.CustomPaymentMethodResultStatus,
      error: LATE_REQUEST,
      requestId,
    });
    return;
  }
  try {
    await new Promise<void>((resolve, reject) => {
      try {
        callback(
          event.customPaymentMethod as never,
          event.billingDetails as never,
          (result) => {
            nativeSdk()
              .customPaymentMethodResultCallback({
                ...result,
                requestId,
              })
              .then(() => resolve())
              .catch(reject);
          }
        );
      } catch (error) {
        reject(error);
      }
    });
  } catch (error) {
    await nativeSdk().customPaymentMethodResultCallback({
      status: 'failed' as PaymentSheet.CustomPaymentMethodResultStatus,
      error: errorMessage(error),
      requestId,
    });
  }
}

function settleOpenCalls(session: Session, message: string): void {
  const confirmWaiter = session.confirmWaiter;
  session.confirmWaiter = null;
  confirmWaiter?.resolve(failedResult(message));
  const updateWaiter = session.updateWaiter;
  session.updateWaiter = null;
  updateWaiter?.resolve('failed');
  const pending = session.pendingUpdate;
  session.pendingUpdate = null;
  pending?.resolve('canceled');
}

async function runNativeUpdate(
  session: Session,
  intent: IntentConfiguration
): Promise<UpdateResult> {
  const intentConfig = nativeIntent(session, intent);
  if (Platform.OS === 'android') {
    if (session.view == null) {
      return 'failed';
    }
    const result = await new Promise<UpdateResult>((resolve) => {
      session.updateWaiter = { resolve };
      session.view?.update(JSON.stringify(intentConfig));
    });
    return result;
  }
  const nativeResult = (await nativeSdk().updateEmbeddedPaymentElement(
    intentConfig as never
  )) as { status?: string; error?: unknown } | null;
  if (nativeResult?.status === 'succeeded') {
    return 'succeeded';
  }
  if (nativeResult?.status === 'canceled') {
    return 'canceled';
  }
  return 'failed';
}

async function runUpdate(
  session: Session,
  patch: Partial<IntentConfiguration> | undefined
): Promise<UpdateResult> {
  if (session.destroyed) {
    return 'failed';
  }
  const intent = {
    ...session.options.intent,
    ...patch,
    mode: patch?.mode ?? session.options.intent.mode,
    onConfirm: patch?.onConfirm ?? session.options.intent.onConfirm,
  } as IntentConfiguration;
  session.options = { ...session.options, intent };
  session.updateRunning = true;
  try {
    const result = await runNativeUpdate(session, intent);
    if (session.destroyed) {
      return 'failed';
    }
    if (result === 'succeeded') {
      session.loadedIntent = intent;
      session.loadError = null;
      notify(session);
    } else if (result === 'failed') {
      session.options = { ...session.options, intent: session.loadedIntent };
    }
    return result;
  } finally {
    session.updateRunning = false;
    const pending = session.pendingUpdate;
    session.pendingUpdate = null;
    if (pending && !session.destroyed) {
      runUpdate(session, pending.patch).then(pending.resolve, () =>
        pending.resolve('failed')
      );
    } else {
      pending?.resolve('canceled');
    }
  }
}

function createController(session: Session): EmbeddedPaymentElementController {
  return {
    get status() {
      return session.status;
    },
    get paymentOption() {
      return session.paymentOption;
    },
    async confirm() {
      if (session.destroyed) {
        return failedResult(DESTROYED);
      }
      if (session.confirming) {
        return failedResult(ALREADY_CONFIRMING);
      }
      session.confirming = true;
      session.status = 'confirming';
      notify(session);
      try {
        const pending = new Promise<EmbeddedPaymentElementResult>((resolve) => {
          session.confirmWaiter = { resolve };
        });
        if (Platform.OS === 'android') {
          if (session.view == null) {
            session.confirmWaiter = null;
            return failedResult(ANDROID_VIEW_MISSING);
          }
          session.view.confirm();
          return await pending;
        }
        nativeSdk()
          .confirmEmbeddedPaymentElement(-1, session.confirmSurfaceId)
          .then((nativeResult) => {
            const waiter = session.confirmWaiter;
            session.confirmWaiter = null;
            waiter?.resolve(toConfirmResult(nativeResult));
          })
          .catch((error) => {
            const waiter = session.confirmWaiter;
            session.confirmWaiter = null;
            waiter?.resolve({
              status: 'failed',
              error: stripeErrorFromNative(error) as StripeError,
            });
          });
        return await pending;
      } catch (error) {
        return {
          status: 'failed',
          error: stripeErrorFromNative(error) as StripeError,
        };
      } finally {
        session.confirming = false;
        if (session.destroyed) {
          session.status = 'destroyed';
          sessions.delete(session.confirmSurfaceId);
        } else {
          session.status = 'ready';
        }
        notify(session);
      }
    },
    async update(patch?: Partial<IntentConfiguration>) {
      if (session.destroyed) {
        return 'failed';
      }
      if (session.updateRunning) {
        session.pendingUpdate?.resolve('canceled');
        return await new Promise<UpdateResult>((resolve) => {
          session.pendingUpdate = { patch, resolve };
        });
      }
      return runUpdate(session, patch);
    },
    async clear() {
      if (session.destroyed) {
        throw new FailedError(DESTROYED);
      }
      if (Platform.OS === 'android') {
        if (session.view == null) {
          throw new FailedError(ANDROID_VIEW_MISSING);
        }
        session.view.clearPaymentOption();
      } else {
        await nativeSdk().clearEmbeddedPaymentOption(
          -1,
          session.confirmSurfaceId
        );
      }
      session.paymentOption = null;
      session.options.onPaymentOptionChange?.(null);
      notify(session);
    },
    async destroy() {
      if (session.destroyed) {
        return;
      }
      session.destroyed = true;
      session.status = 'destroyed';
      settleOpenCalls(session, DESTROYED);
      if (!session.confirming) {
        sessions.delete(session.confirmSurfaceId);
      }
      notify(session);
    },
  };
}

export type EmbeddedPaymentElementBinding = {
  readonly confirmSurfaceId: string;
  readonly configuration: Record<string, unknown>;
  readonly intentConfiguration: Record<string, unknown>;
  attachView(view: NativeView | null): void;
  subscribe(listener: () => void): () => void;
  loadError(): Error | null;
  nativeLoaded(): boolean;
  height(): number | undefined;
};

const bindings = new WeakMap<
  EmbeddedPaymentElementController,
  EmbeddedPaymentElementBinding
>();

export function embeddedPaymentElementBinding(
  controller: EmbeddedPaymentElementController | null
): EmbeddedPaymentElementBinding | null {
  if (controller == null) {
    return null;
  }
  return bindings.get(controller) ?? null;
}

export function embeddedLoadError(
  controller: EmbeddedPaymentElementController | null
): Error | null {
  const binding = embeddedPaymentElementBinding(controller);
  return binding?.loadError() ?? null;
}

export function embeddedNativeLoaded(
  controller: EmbeddedPaymentElementController | null
): boolean {
  const binding = embeddedPaymentElementBinding(controller);
  return binding?.nativeLoaded() ?? false;
}

/**
 * Creates an Embedded Payment Element controller. The element runs on the
 * client you pass. Creating it does not install the client.
 *
 * On Android the element loads when `EmbeddedPaymentElementView` mounts, so
 * this call returns before that load finishes. A failed load is reported
 * through the hook's `error`.
 */
export async function createEmbeddedPaymentElement(
  client: StripeClient,
  options: CreateEmbeddedPaymentElementOptions
): Promise<EmbeddedPaymentElementController> {
  requireClient(client);
  const session: Session = {
    confirmSurfaceId: `embedded-${runtimeKey}-${nextElementId}`,
    client,
    options,
    loadedIntent: options.intent,
    status: 'ready',
    paymentOption: null,
    confirming: false,
    destroyed: false,
    nativeLoaded: Platform.OS !== 'android',
    height: undefined,
    loadError: null,
    view: null,
    confirmWaiter: null,
    updateWaiter: null,
    updateRunning: false,
    pendingUpdate: null,
    listeners: new Set(),
  };
  nextElementId += 1;
  sessions.set(session.confirmSurfaceId, session);
  bindSharedListeners();
  try {
    await nativeSdk().createEmbeddedPaymentElement(
      nativeIntent(session, options.intent) as never,
      nativeConfiguration(session) as never
    );
    if (session.loadError) {
      throw session.loadError;
    }
  } catch (error) {
    session.destroyed = true;
    session.status = 'destroyed';
    sessions.delete(session.confirmSurfaceId);
    throw stripeErrorFromNative(error);
  }
  const controller = createController(session);
  bindings.set(controller, {
    confirmSurfaceId: session.confirmSurfaceId,
    get configuration() {
      return nativeConfiguration(session);
    },
    get intentConfiguration() {
      return nativeIntent(session, session.options.intent);
    },
    attachView(view) {
      session.view = view;
      if (view == null && session.updateWaiter) {
        const waiter = session.updateWaiter;
        session.updateWaiter = null;
        waiter.resolve('failed');
      }
    },
    subscribe(listener) {
      session.listeners.add(listener);
      return () => {
        session.listeners.delete(listener);
      };
    },
    loadError() {
      return session.loadError;
    },
    nativeLoaded() {
      return session.nativeLoaded;
    },
    height() {
      return session.height;
    },
  });
  return controller;
}
