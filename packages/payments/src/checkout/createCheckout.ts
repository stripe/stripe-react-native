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
  CheckoutController,
  CheckoutControllerStatus,
  CheckoutCurrencySelectorElement,
  CheckoutPaymentElement,
  CheckoutPaymentStatus,
  CheckoutResult,
  CheckoutSession,
  CreateCheckoutOptions,
} from './types';

const DESTROYED = 'This Checkout controller was destroyed.';
const MISSING_CLIENT = 'createCheckout requires a StripeClient.';
const MISSING_SESSION = 'Checkout did not return a session.';
const PAYMENT_ELEMENT = 'Payment Element was not created by this SDK.';
const CURRENCY_SELECTOR =
  'Currency Selector Element was not created by this SDK.';

const CONTROLLER_STATUSES = new Set<CheckoutControllerStatus>([
  'ready',
  'updating',
  'confirming',
  'destroyed',
]);

const PAYMENT_STATUSES = new Set<CheckoutPaymentStatus>([
  'paid',
  'unpaid',
  'noPaymentRequired',
]);

type NativeSdk = {
  createCheckout(
    params: Record<string, unknown>,
    controllerId: string,
    client?: ReturnType<typeof resolveClientArgs> | null
  ): Promise<unknown>;
  updateCheckoutEmail(
    controllerId: string,
    email: string | null
  ): Promise<void>;
  updateCheckoutShippingAddress(
    controllerId: string,
    params: Record<string, unknown>
  ): Promise<void>;
  applyCheckoutPromotionCode(
    controllerId: string,
    promotionCode: string
  ): Promise<void>;
  removeCheckoutPromotionCode(controllerId: string): Promise<void>;
  clearCheckoutPaymentOption(controllerId: string): Promise<void>;
  confirmCheckout(controllerId: string): Promise<unknown>;
  presentCheckoutPaymentElement(controllerId: string): Promise<void>;
  destroyCheckout(controllerId: string): Promise<void>;
  runCheckoutServerUpdate(
    controllerId: string,
    operationId: string
  ): Promise<void>;
  completeCheckoutServerUpdate(
    controllerId: string,
    operationId: string,
    error: string | null
  ): Promise<void>;
};

const paymentElementIds = new WeakMap<CheckoutPaymentElement, string>();
const currencySelectorElementIds = new WeakMap<
  CheckoutCurrencySelectorElement,
  string
>();

let iosEmitter: InstanceType<typeof NativeEventEmitter> | null = null;

function checkoutEmitter(): {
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
    return iosEmitter as unknown as ReturnType<typeof checkoutEmitter>;
  }
  return DeviceEventEmitter;
}

function nativeSdk(): NativeSdk {
  return TurboModuleRegistry.getEnforcing('StripePayments') as NativeSdk;
}

function createBridgeId(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(
    /[xy]/g,
    (character) => {
      const random = Math.floor(Math.random() * 16);
      return (character === 'x' ? random : (random % 4) + 8).toString(16);
    }
  );
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value == null || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function hasError(result: unknown): boolean {
  return (
    result != null &&
    typeof result === 'object' &&
    'error' in result &&
    (result as { error?: unknown }).error != null
  );
}

function stripFunctions(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(stripFunctions);
  }
  const record = asRecord(value);
  if (record == null) {
    return value;
  }
  const output: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(record)) {
    if (typeof entry === 'function') {
      continue;
    }
    output[key] = stripFunctions(entry);
  }
  return output;
}

function nativeOptions(
  options: CreateCheckoutOptions
): Record<string, unknown> {
  const params: Record<string, unknown> = {
    clientSecret: options.clientSecret,
    returnURL: options.returnURL,
  };
  if (options.defaults != null) {
    params.defaults = options.defaults;
  }
  if (options.merchantDisplayName != null) {
    params.merchantDisplayName = options.merchantDisplayName;
  }
  if (options.style != null) {
    params.style = options.style;
  }
  if (options.paymentElement != null) {
    params.paymentElement = stripFunctions(options.paymentElement);
  }
  if (options.currencySelectorElement != null) {
    params.currencySelectorElement = stripFunctions(
      options.currencySelectorElement
    );
  }
  return params;
}

function isPaymentStatus(value: unknown): value is CheckoutPaymentStatus {
  return (
    typeof value === 'string' &&
    PAYMENT_STATUSES.has(value as CheckoutPaymentStatus)
  );
}

function toCheckoutResult(result: unknown): CheckoutResult {
  const record = asRecord(result);
  const status = record?.status;
  if (status === 'completed' || status === 'succeeded') {
    if (!isPaymentStatus(record?.paymentStatus)) {
      throw new FailedError('The operation failed');
    }
    return { status: 'succeeded', paymentStatus: record.paymentStatus };
  }
  if (status === 'canceled') {
    return { status: 'canceled' };
  }
  if (status === 'failed') {
    const nested = record?.error;
    return {
      status: 'failed',
      error: stripeErrorFromNative(nested == null ? record : nested),
    };
  }
  throw stripeErrorFromNative(result);
}

function controllerStatus(value: unknown): CheckoutControllerStatus | null {
  if (
    typeof value === 'string' &&
    CONTROLLER_STATUSES.has(value as CheckoutControllerStatus)
  ) {
    return value as CheckoutControllerStatus;
  }
  return null;
}

/** Preview. May be removed. */
export async function createCheckout(
  client: StripeClient,
  options: CreateCheckoutOptions
): Promise<CheckoutController> {
  return createCheckoutController(client, options);
}

export async function createCheckoutController(
  client: StripeClient,
  options: CreateCheckoutOptions,
  onUpdate?: (controller: CheckoutController) => void
): Promise<CheckoutController> {
  if ((client as StripeClient | null) == null) {
    throw new FailedError(MISSING_CLIENT);
  }
  const sdk = nativeSdk();
  const controllerId = createBridgeId();
  let status: CheckoutControllerStatus = 'ready';
  let session: CheckoutSession | undefined;
  let destroyPromise: Promise<void> | undefined;
  let controller: CheckoutController | undefined;
  const onSelect =
    options.paymentElement?.rowSelectionBehavior?.type === 'immediateAction'
      ? options.paymentElement.rowSelectionBehavior.onSelectPaymentOption
      : undefined;
  const emitter = checkoutEmitter();
  const updateSubscription = emitter.addListener(
    'checkoutControllerDidUpdate',
    (payload) => {
      if (payload.controllerId !== controllerId || status === 'destroyed') {
        return;
      }
      const nextStatus = controllerStatus(payload.status);
      if (nextStatus != null) {
        status = nextStatus;
      }
      const nextSession = asRecord(payload.session);
      if (nextSession != null) {
        session = nextSession as CheckoutSession;
      }
      if (controller) {
        onUpdate?.(controller);
      }
    }
  );
  const selectionSubscription =
    onSelect == null
      ? null
      : emitter.addListener(
          'checkoutControllerDidSelectPaymentOption',
          (payload) => {
            if (
              payload.controllerId === controllerId &&
              status !== 'destroyed'
            ) {
              onSelect();
            }
          }
        );
  const removeListeners = () => {
    updateSubscription.remove();
    selectionSubscription?.remove();
  };

  const assertActive = () => {
    if (status === 'destroyed') {
      throw new FailedError(DESTROYED);
    }
  };

  try {
    const result = await sdk.createCheckout(
      nativeOptions(options),
      controllerId,
      resolveClientArgs(client)
    );
    const created = asRecord(result);
    if (hasError(result)) {
      throw stripeErrorFromNative(result);
    }
    const initialSession = created?.session;
    if (typeof initialSession !== 'object' || initialSession == null) {
      await sdk.destroyCheckout(controllerId);
      throw new FailedError(MISSING_SESSION);
    }
    session = initialSession as CheckoutSession;
    const currencySelectorElement =
      options.currencySelectorElement != null &&
      created?.isCurrencySelectorAvailable === true
        ? ({} as CheckoutCurrencySelectorElement)
        : null;

    const perform = async <T>(operation: () => Promise<T>): Promise<T> => {
      assertActive();
      try {
        return await operation();
      } catch (error) {
        throw stripeErrorFromNative(error);
      }
    };

    const paymentElement: CheckoutPaymentElement = {
      present: () =>
        perform(() => sdk.presentCheckoutPaymentElement(controllerId)),
    };
    paymentElementIds.set(paymentElement, controllerId);
    if (currencySelectorElement != null) {
      currencySelectorElementIds.set(currencySelectorElement, controllerId);
    }

    controller = {
      get status() {
        return status;
      },
      get session() {
        return session as CheckoutSession;
      },
      paymentElement,
      currencySelectorElement,
      updateEmail: (email) =>
        perform(() => sdk.updateCheckoutEmail(controllerId, email)),
      updateShippingAddress: (params) =>
        perform(() => sdk.updateCheckoutShippingAddress(controllerId, params)),
      applyPromotionCode: (promotionCode) =>
        perform(() =>
          sdk.applyCheckoutPromotionCode(controllerId, promotionCode.trim())
        ),
      removePromotionCode: () =>
        perform(() => sdk.removeCheckoutPromotionCode(controllerId)),
      clearPaymentOption: () =>
        perform(() => sdk.clearCheckoutPaymentOption(controllerId)),
      runServerUpdate: (serverUpdate) =>
        perform(() => runServerUpdate(sdk, controllerId, serverUpdate)),
      confirm: async () => {
        assertActive();
        try {
          return toCheckoutResult(await sdk.confirmCheckout(controllerId));
        } catch (error) {
          throw stripeErrorFromNative(error);
        }
      },
      destroy: () => {
        if (destroyPromise) {
          return destroyPromise;
        }
        status = 'destroyed';
        removeListeners();
        destroyPromise = sdk.destroyCheckout(controllerId).catch((error) => {
          throw stripeErrorFromNative(error);
        });
        return destroyPromise;
      },
    };
    return controller;
  } catch (error) {
    removeListeners();
    throw stripeErrorFromNative(error);
  }
}

async function runServerUpdate(
  sdk: NativeSdk,
  controllerId: string,
  serverUpdate: () => Promise<void>
): Promise<void> {
  const operationId = createBridgeId();
  let active = true;
  let requested = false;
  let rejectCompletion!: (error: unknown) => void;
  const completionFailure = new Promise<never>((_, reject) => {
    rejectCompletion = reject;
  });
  const complete = async (error: string | null) => {
    if (active) {
      await sdk.completeCheckoutServerUpdate(controllerId, operationId, error);
    }
  };
  const subscription = checkoutEmitter().addListener(
    'checkoutServerUpdateRequested',
    (event) => {
      if (
        !active ||
        event.controllerId !== controllerId ||
        event.operationId !== operationId ||
        requested
      ) {
        return;
      }
      requested = true;
      Promise.resolve()
        .then(serverUpdate)
        .then(
          () => complete(null),
          (error: unknown) =>
            complete(error instanceof Error ? error.message : String(error))
        )
        .catch(rejectCompletion);
    }
  );
  try {
    await Promise.race([
      sdk.runCheckoutServerUpdate(controllerId, operationId),
      completionFailure,
    ]);
  } finally {
    active = false;
    subscription.remove();
  }
}

export function checkoutPaymentElementId(
  element: CheckoutPaymentElement
): string {
  const id = paymentElementIds.get(element);
  if (id == null) {
    throw new FailedError(PAYMENT_ELEMENT);
  }
  return id;
}

export function checkoutCurrencySelectorElementId(
  element: CheckoutCurrencySelectorElement
): string {
  const id = currencySelectorElementIds.get(element);
  if (id == null) {
    throw new FailedError(CURRENCY_SELECTOR);
  }
  return id;
}
