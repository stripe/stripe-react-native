import { TurboModuleRegistry } from 'react-native';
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
  CreatePaymentSheetOptions,
  FlowController,
  IntentConfiguration,
  PaymentOption,
  PaymentSheetController,
  PaymentSheetControllerStatus,
  PaymentSheetResult,
  PresentPaymentSheetOptions,
} from './types/paymentSheet';

export type {
  ApplePayParams,
  ConfirmationTokenEvent,
  OrderTrackingDetails,
  CreatePaymentSheetOptions,
  FlowController,
  IntentConfiguration,
  PaymentMethodEvent,
  PaymentOption,
  PaymentSheetController,
  PaymentSheetControllerStatus,
  PaymentSheetResult,
  PresentPaymentSheetOptions,
  UpdateResult,
} from './types/paymentSheet';

const MISSING_CLIENT = 'A StripeClient is required.';
const DESTROYED = 'This Payment Sheet was destroyed.';
const REPLACED = 'A newer Payment Sheet replaced this one. Create it again.';
const COMPLETED =
  'This Payment Sheet already completed a payment. Create it again.';
const ALREADY_PRESENTING = 'A Payment Sheet present is already in progress.';
const ALREADY_CONFIRMING = 'A payment confirmation is already in progress.';
const EMPTY_PRESENT =
  'Payment Sheet returned no result. Check the PaymentIntent or SetupIntent status before retrying.';
const UPDATE_NEEDS_INTENT =
  'update is only available when the sheet was created with intent. Destroy this sheet and create it again.';
const LATE_REQUEST = 'This Payment Sheet is no longer active.';

type NativeResult = {
  error?: unknown;
  paymentOption?: PaymentOption | null;
} | null;

type EventSubscription = { remove: () => void };

type ConfirmHandlerEvent = {
  sheetId?: string;
  requestId?: string;
  paymentMethod: unknown;
  shouldSavePaymentMethod: boolean;
};

type ConfirmationTokenHandlerEvent = {
  sheetId?: string;
  requestId?: string;
  confirmationToken: unknown;
};

type CustomPaymentMethodHandlerEvent = {
  sheetId?: string;
  requestId?: string;
  customPaymentMethod: unknown;
  billingDetails: unknown;
};

type IntentError = {
  code: 'Failed';
  message: string;
  localizedMessage: string;
};

type Session = {
  sheetId: string;
  client: StripeClient;
  options: CreatePaymentSheetOptions;
  loadedOptions: CreatePaymentSheetOptions;
  status: PaymentSheetControllerStatus;
  presenting: boolean;
  confirming: boolean;
  endedMessage: string | null;
  customFlow: boolean;
  paymentOption: PaymentOption | null;
  updateGeneration: number;
  lastSuccessfulUpdateGeneration: number;
  failedNewestUpdateGeneration: number;
};

const sessions = new Map<string, Session>();
let sharedSubscriptions: EventSubscription[] = [];
let liveSession: Session | null = null;

const runtimeKey = `${Date.now().toString(36)}${Math.random()
  .toString(36)
  .slice(2, 10)}`;
let nextSheetId = 1;

function releaseSession(session: Session): void {
  if (sessions.get(session.sheetId) === session) {
    sessions.delete(session.sheetId);
  }
  if (liveSession === session) {
    liveSession = null;
  }
}

function endSession(session: Session, message: string): void {
  if (session.endedMessage) {
    return;
  }
  session.endedMessage = message;
  session.status = 'destroyed';
  if (!busy(session)) {
    releaseSession(session);
  }
}

function answerOrderTrackingEmpty(): void {
  nativeSdk()
    .configureOrderTracking('', '', '', '')
    .catch(() => undefined);
}

function ownsPaymentSheetEvent(sheetId?: string): boolean {
  return sheetId == null || sheetId.startsWith('payment-sheet-');
}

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

function nativeParams(
  options: CreatePaymentSheetOptions,
  sheetId: string,
  customFlow = false
): Record<string, unknown> {
  const {
    intent,
    applePay,
    customPaymentMethodConfiguration,
    paymentIntentClientSecret,
    setupIntentClientSecret,
    ...rest
  } = options;
  const params: Record<string, unknown> = { ...rest, sheetId };
  if (customFlow) {
    params.customFlow = true;
  }

  if (paymentIntentClientSecret != null) {
    params.paymentIntentClientSecret = paymentIntentClientSecret;
  }
  if (setupIntentClientSecret != null) {
    params.setupIntentClientSecret = setupIntentClientSecret;
  }

  if (intent) {
    params.intentConfiguration = nativeIntentConfiguration(intent);
  }

  if (applePay) {
    const { setOrderTracking, ...applePayRest } = applePay;
    params.applePay = setOrderTracking
      ? { ...applePayRest, setOrderTracking: true }
      : applePayRest;
  }

  if (customPaymentMethodConfiguration) {
    params.customPaymentMethodConfiguration = {
      ...customPaymentMethodConfiguration,
      confirmCustomPaymentMethodCallback: true,
    };
  }

  return params;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message !== '') {
    return error.message;
  }
  return 'The operation failed';
}

function failedIntentError(
  message: string,
  localizedMessage?: string | null
): IntentError {
  return {
    code: 'Failed',
    message,
    localizedMessage:
      typeof localizedMessage === 'string' && localizedMessage !== ''
        ? localizedMessage
        : message,
  };
}

function intentAnswer(
  result:
    | { clientSecret: string }
    | { error: { message?: string; localizedMessage?: string | null } }
): { clientSecret: string } | { error: IntentError } {
  if ('clientSecret' in result && typeof result.clientSecret === 'string') {
    return { clientSecret: result.clientSecret };
  }
  const error = 'error' in result ? result.error : undefined;
  const message =
    typeof error?.message === 'string' && error.message !== ''
      ? error.message
      : 'The operation failed';
  return {
    error: failedIntentError(message, error?.localizedMessage),
  };
}

function toPresentResult(result: unknown): PaymentSheetResult {
  if (result == null) {
    return { status: 'failed', error: new FailedError(EMPTY_PRESENT) };
  }
  if (typeof result === 'object' && result !== null && 'error' in result) {
    const error = stripeErrorFromNative(result);
    if (error.code === 'Canceled') {
      return { status: 'canceled' };
    }
    if (error instanceof StripeError) {
      return { status: 'failed', error };
    }
    return { status: 'failed', error: new FailedError(error.message) };
  }
  return { status: 'completed' };
}

function readPaymentOption(result: unknown): PaymentOption | null {
  if (result == null || typeof result !== 'object') {
    return null;
  }
  const option = (result as { paymentOption?: unknown }).paymentOption;
  if (
    option == null ||
    typeof option !== 'object' ||
    typeof (option as PaymentOption).label !== 'string'
  ) {
    return null;
  }
  return {
    label: (option as PaymentOption).label,
    image:
      typeof (option as PaymentOption).image === 'string'
        ? (option as PaymentOption).image
        : '',
  };
}

function toFlowPresentResult(
  result: unknown,
  session: Session
): PaymentSheetResult {
  const option = readPaymentOption(result);
  if (option) {
    session.paymentOption = option;
  }
  if (result == null) {
    return { status: 'failed', error: new FailedError(EMPTY_PRESENT) };
  }
  if (typeof result === 'object' && result !== null && 'error' in result) {
    const mapped = toPresentResult(result);
    if (!option && mapped.status === 'canceled') {
      session.paymentOption = null;
    }
    return mapped;
  }
  if (
    typeof result === 'object' &&
    result !== null &&
    (result as { didCancel?: unknown }).didCancel === true
  ) {
    return { status: 'canceled' };
  }
  if (session.paymentOption) {
    return { status: 'selected', paymentOption: session.paymentOption };
  }
  return { status: 'canceled' };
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
      if (!ownsPaymentSheetEvent(event.sheetId)) {
        return;
      }
      answerLateIntentRequest(event.requestId).catch(() => undefined);
    })
  );
  sharedSubscriptions.push(
    sdk.onConfirmationTokenHandlerCallback((event) => {
      const session = sessions.get(event.sheetId);
      if (session) {
        handleConfirmationToken(session, event).catch(() => undefined);
        return;
      }
      if (!ownsPaymentSheetEvent(event.sheetId)) {
        return;
      }
      answerLateConfirmationTokenRequest(event.requestId).catch(
        () => undefined
      );
    })
  );
  sharedSubscriptions.push(
    sdk.onCustomPaymentMethodConfirmHandlerCallback((event) => {
      const session = sessions.get(event.sheetId);
      if (session) {
        handleCustomPaymentMethod(session, event).catch(() => undefined);
        return;
      }
      if (!ownsPaymentSheetEvent(event.sheetId)) {
        return;
      }
      answerLateCustomPaymentMethodRequest(event.requestId).catch(
        () => undefined
      );
    })
  );
  sharedSubscriptions.push(
    sdk.onOrderTrackingCallback((event) => {
      const session = sessions.get(event.sheetId);
      if (!session) {
        answerOrderTrackingEmpty();
        return;
      }
      handleOrderTracking(session).catch(() => undefined);
    })
  );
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
  event: ConfirmHandlerEvent
): Promise<void> {
  const requestId = event.requestId;
  const onConfirm = session.options.intent?.onConfirm;
  if (!onConfirm) {
    await nativeSdk().intentCreationCallback({
      error: failedIntentError(LATE_REQUEST),
      ...(requestId ? { requestId } : {}),
    });
    return;
  }
  try {
    const answer = intentAnswer(
      await onConfirm({
        type: 'paymentMethod',
        paymentMethod: event.paymentMethod as never,
        shouldSavePaymentMethod: event.shouldSavePaymentMethod,
      })
    );
    await nativeSdk().intentCreationCallback({
      ...answer,
      ...(requestId ? { requestId } : {}),
    });
  } catch (error) {
    const message = errorMessage(error);
    await nativeSdk().intentCreationCallback({
      error: failedIntentError(message),
      ...(requestId ? { requestId } : {}),
    });
  }
}

async function handleConfirmationToken(
  session: Session,
  event: ConfirmationTokenHandlerEvent
): Promise<void> {
  const requestId = event.requestId;
  const onConfirm = session.options.intent?.onConfirm;
  if (!onConfirm) {
    await nativeSdk().confirmationTokenCreationCallback({
      error: failedIntentError(LATE_REQUEST),
      ...(requestId ? { requestId } : {}),
    });
    return;
  }
  try {
    const answer = intentAnswer(
      await onConfirm({
        type: 'confirmationToken',
        confirmationToken: event.confirmationToken as never,
      })
    );
    await nativeSdk().confirmationTokenCreationCallback({
      ...answer,
      ...(requestId ? { requestId } : {}),
    });
  } catch (error) {
    const message = errorMessage(error);
    await nativeSdk().confirmationTokenCreationCallback({
      error: failedIntentError(message),
      ...(requestId ? { requestId } : {}),
    });
  }
}

async function handleCustomPaymentMethod(
  session: Session,
  event: CustomPaymentMethodHandlerEvent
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

async function handleOrderTracking(session: Session): Promise<void> {
  const setOrderTracking = session.options.applePay?.setOrderTracking;
  if (!setOrderTracking) {
    answerOrderTrackingEmpty();
    return;
  }
  try {
    const details = await setOrderTracking();
    await nativeSdk().configureOrderTracking(
      details.orderTypeIdentifier,
      details.orderIdentifier,
      details.webServiceUrl,
      details.authenticationToken
    );
  } catch {
    answerOrderTrackingEmpty();
  }
}

async function loadSheet(
  session: Session,
  options: CreatePaymentSheetOptions = session.options,
  update = false
): Promise<void> {
  const result = (await nativeSdk().initPaymentSheet({
    ...nativeParams(options, session.sheetId, session.customFlow),
    client: resolveClientArgs(session.client),
    ...(update ? { update: true } : {}),
  } as never)) as NativeResult;
  if (result?.error) {
    throw stripeErrorFromNative(result);
  }
  if (session.customFlow) {
    session.paymentOption = readPaymentOption(result);
  }
}

function busy(session: Session): boolean {
  return session.presenting || session.confirming;
}

function createController(session: Session): PaymentSheetController {
  const controller: PaymentSheetController = {
    get status() {
      return session.status;
    },
    async present(options?: PresentPaymentSheetOptions) {
      if (session.endedMessage) {
        return {
          status: 'failed',
          error: new FailedError(session.endedMessage),
        };
      }
      if (session.presenting) {
        return {
          status: 'failed',
          error: new FailedError(ALREADY_PRESENTING),
        };
      }
      session.presenting = true;
      session.status = 'presenting';
      try {
        const result = await nativeSdk().presentPaymentSheet({
          ...(options ?? {}),
          sheetId: session.sheetId,
        } as never);
        const mapped = session.customFlow
          ? toFlowPresentResult(result, session)
          : toPresentResult(result);
        if (mapped.status === 'completed' && session.endedMessage == null) {
          session.endedMessage = COMPLETED;
        }
        return mapped;
      } catch (error) {
        return {
          status: 'failed',
          error: stripeErrorFromNative(error) as StripeError,
        };
      } finally {
        session.presenting = false;
        if (session.endedMessage) {
          session.status = 'destroyed';
          if (!session.confirming) {
            releaseSession(session);
          }
        } else {
          session.status = 'ready';
        }
      }
    },
    async update(patch: Partial<IntentConfiguration>) {
      if (session.endedMessage) {
        throw new FailedError(session.endedMessage);
      }
      if (session.options.intent == null) {
        throw new FailedError(UPDATE_NEEDS_INTENT);
      }
      const generation = ++session.updateGeneration;
      const options: CreatePaymentSheetOptions = {
        ...session.options,
        intent: {
          ...session.options.intent,
          ...patch,
          mode: patch.mode ?? session.options.intent.mode,
        } as IntentConfiguration,
      };
      session.options = options;
      try {
        await loadSheet(session, options, true);
      } catch {
        if (generation !== session.updateGeneration) {
          return 'canceled';
        }
        session.failedNewestUpdateGeneration = generation;
        session.options = session.loadedOptions;
        return 'failed';
      }
      if (generation > session.lastSuccessfulUpdateGeneration) {
        session.loadedOptions = options;
        session.lastSuccessfulUpdateGeneration = generation;
        if (session.failedNewestUpdateGeneration === session.updateGeneration) {
          session.options = options;
        }
      }
      if (generation !== session.updateGeneration) {
        return 'canceled';
      }
      session.failedNewestUpdateGeneration = 0;
      return 'succeeded';
    },
    async destroy() {
      endSession(session, DESTROYED);
    },
  };
  return controller;
}

function createFlowControllerHandle(session: Session): FlowController {
  const sheet = createController(session);
  return {
    get status() {
      return sheet.status;
    },
    present: (options) => sheet.present(options),
    update: (patch) => sheet.update(patch),
    destroy: () => sheet.destroy(),
    get paymentOption() {
      return session.paymentOption;
    },
    async confirm() {
      if (session.endedMessage) {
        return {
          status: 'failed',
          error: new FailedError(session.endedMessage),
        };
      }
      if (session.confirming) {
        return {
          status: 'failed',
          error: new FailedError(ALREADY_CONFIRMING),
        };
      }
      session.confirming = true;
      try {
        const result = await nativeSdk().confirmPaymentSheetPayment(
          session.sheetId
        );
        const mapped = toPresentResult(result);
        if (mapped.status === 'completed') {
          session.paymentOption = null;
          if (session.endedMessage == null) {
            session.endedMessage = COMPLETED;
          }
        }
        return mapped;
      } catch (error) {
        return {
          status: 'failed',
          error: stripeErrorFromNative(error) as StripeError,
        };
      } finally {
        session.confirming = false;
        if (session.endedMessage && !session.presenting) {
          session.status = 'destroyed';
          releaseSession(session);
        }
      }
    },
  };
}

async function createSheetSession(
  client: StripeClient,
  options: CreatePaymentSheetOptions,
  customFlow: boolean
): Promise<Session> {
  requireClient(client);
  const session: Session = {
    sheetId: `payment-sheet-${runtimeKey}-${nextSheetId}`,
    client,
    options,
    loadedOptions: options,
    status: 'ready',
    presenting: false,
    confirming: false,
    endedMessage: null,
    customFlow,
    paymentOption: null,
    updateGeneration: 0,
    lastSuccessfulUpdateGeneration: 0,
    failedNewestUpdateGeneration: 0,
  };
  nextSheetId += 1;
  sessions.set(session.sheetId, session);
  bindSharedListeners();
  try {
    await loadSheet(session);
  } catch (error) {
    session.endedMessage = DESTROYED;
    session.status = 'destroyed';
    sessions.delete(session.sheetId);
    throw stripeErrorFromNative(error);
  }
  if (liveSession && liveSession !== session) {
    endSession(liveSession, REPLACED);
  }
  liveSession = session;
  session.loadedOptions = session.options;
  return session;
}

/**
 * Creates a Payment Sheet controller. The sheet runs on the client you pass.
 * Creating a sheet does not install the client. A later successful create
 * destroys this controller.
 *
 * @param client Stripe client instance.
 * @param options Payment Sheet configuration. Pass exactly one of
 * `paymentIntentClientSecret`, `setupIntentClientSecret`, and `intent`.
 * @returns The controller handle.
 *
 * @example
 * ```ts
 * const sheet = await createPaymentSheet(client, {
 *   paymentIntentClientSecret: 'pi_..._secret_...',
 *   merchantDisplayName: 'Example Ltd.',
 *   returnURL: 'myapp://stripe-redirect',
 * });
 * const result = await sheet.present();
 * await sheet.destroy();
 * ```
 */
export async function createPaymentSheet(
  client: StripeClient,
  options: CreatePaymentSheetOptions
): Promise<PaymentSheetController> {
  const session = await createSheetSession(client, options, false);
  return createController(session);
}

/**
 * Creates a Flow Controller. The sheet runs on the client you pass.
 * Creating a controller does not install the client. A later successful
 * Payment Sheet or Flow Controller create destroys this controller.
 * `present` shows the payment options. Call `confirm` after the customer
 * chooses.
 *
 * @param client Stripe client instance.
 * @param options Payment Sheet configuration. Pass exactly one of
 * `paymentIntentClientSecret`, `setupIntentClientSecret`, and `intent`.
 * @returns The controller handle.
 *
 * @example
 * ```ts
 * const controller = await createFlowController(client, {
 *   setupIntentClientSecret: 'seti_..._secret_...',
 *   merchantDisplayName: 'Example Ltd.',
 *   returnURL: 'myapp://stripe-redirect',
 * });
 * const selected = await controller.present();
 * if (selected.status === 'selected') {
 *   await controller.confirm();
 * }
 * await controller.destroy();
 * ```
 */
export async function createFlowController(
  client: StripeClient,
  options: CreatePaymentSheetOptions
): Promise<FlowController> {
  const session = await createSheetSession(client, options, true);
  return createFlowControllerHandle(session);
}

/**
 * Clears saved Payment Sheet customer authentication, such as Link login.
 * This takes no client. Native Stripe stores that login once per app, so the
 * call clears it for every client. Call it when the user logs out.
 */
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
