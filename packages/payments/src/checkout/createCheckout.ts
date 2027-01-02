import { TurboModuleRegistry } from 'react-native';
import {
  CanceledError,
  FailedError,
  StripeError,
  TimeoutError,
  resolveClientArgs,
  stripeErrorFromNative,
  type StripeClient,
} from '@stripe/react-native-core';
import type { Spec as NativeStripePaymentsSpec } from '../specs/NativeStripePaymentsModule';
import {
  addCheckoutControllerListener,
  addCheckoutExpressResultListener,
  addCheckoutServerUpdateListener,
  createCheckoutBridgeId,
} from './events';
import { attachCheckoutBinding, notifyCheckoutBinding } from './binding';
import type {
  CheckoutController,
  CheckoutControllerStatus,
  CheckoutCurrencySelectorElement,
  CheckoutExpressCheckoutElement,
  CheckoutPaymentElement,
  CheckoutPaymentStatus,
  CheckoutResult,
  CheckoutSession,
  CreateCheckoutOptions,
} from './types';

const DESTROYED = 'This Checkout controller was destroyed.';
const MISSING_CLIENT = 'A StripeClient is required.';
const MISSING_SESSION = 'Checkout did not return a session.';
const UNKNOWN_PAYMENT_STATUS =
  'Stripe reported Checkout completed without a known payment status. Check the Checkout Session status before retrying.';
const CONFIRM_FAILED = 'The operation failed';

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

function nativeSdk(): NativeStripePaymentsSpec {
  return TurboModuleRegistry.getEnforcing<NativeStripePaymentsSpec>(
    'StripePayments'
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
    params.paymentElement = { ...options.paymentElement };
  }
  if (options.currencySelectorElement != null) {
    params.currencySelectorElement = { ...options.currencySelectorElement };
  }
  if (options.expressCheckoutElement != null) {
    const configuration: Record<string, unknown> = {
      ...options.expressCheckoutElement,
    };
    delete configuration.onResult;
    params.expressCheckoutElement = configuration;
  }
  return params;
}

function hasAvailableExpressWallet(
  session: CheckoutSession | undefined
): boolean {
  return Object.values(
    session?.availableExpressCheckoutPaymentMethods ?? {}
  ).some((method) => method.available);
}

function isPaymentStatus(value: unknown): value is CheckoutPaymentStatus {
  return (
    typeof value === 'string' &&
    PAYMENT_STATUSES.has(value as CheckoutPaymentStatus)
  );
}

function nativeErrorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error == null) {
    return undefined;
  }
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
}

function asStripeError(error: unknown): StripeError {
  if (error instanceof StripeError) {
    return error;
  }
  const mapped = stripeErrorFromNative(error);
  if (!(mapped instanceof StripeError)) {
    return new FailedError(mapped.message);
  }
  // Core maps a rejected Error to Failed and keeps userInfo details. Restore
  // Canceled and Timeout from the rejection code without dropping those details.
  const code = nativeErrorCode(error);
  if (code === 'Canceled' && mapped.code !== 'Canceled') {
    return new CanceledError(mapped.message, mapped);
  }
  if (code === 'Timeout' && mapped.code !== 'Timeout') {
    return new TimeoutError(mapped.message, mapped);
  }
  return mapped;
}

function failedResult(error: unknown): CheckoutResult {
  return { status: 'failed', error: asStripeError(error) };
}

function toCheckoutResult(result: unknown): CheckoutResult {
  const record = asRecord(result);
  const status = record?.status;
  if (status === 'completed' || status === 'succeeded') {
    if (!isPaymentStatus(record?.paymentStatus)) {
      return {
        status: 'failed',
        error: new FailedError(UNKNOWN_PAYMENT_STATUS),
      };
    }
    return { status: 'succeeded', paymentStatus: record.paymentStatus };
  }
  if (status === 'canceled') {
    return { status: 'canceled' };
  }
  if (status === 'failed') {
    const nested = record?.error;
    return failedResult(nested == null ? record : nested);
  }
  if (hasError(result)) {
    return failedResult(result);
  }
  return {
    status: 'failed',
    error: new FailedError(CONFIRM_FAILED),
  };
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

async function runServerUpdate(
  sdk: NativeStripePaymentsSpec,
  controllerId: string,
  serverUpdate: () => Promise<void>
): Promise<void> {
  const operationId = createCheckoutBridgeId();
  let active = true;
  let requested = false;
  let serverUpdateFailed = false;
  let rejectCompletion!: (error: unknown) => void;
  const completionFailure = new Promise<never>((_, reject) => {
    rejectCompletion = reject;
  });
  const complete = async (error: string | null) => {
    if (active) {
      await sdk.completeCheckoutServerUpdate(controllerId, operationId, error);
    }
  };
  const subscription = addCheckoutServerUpdateListener((event) => {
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
        (error: unknown) => {
          serverUpdateFailed = true;
          return complete(
            error instanceof Error ? error.message : String(error)
          );
        }
      )
      .catch(rejectCompletion);
  });
  try {
    await Promise.race([
      sdk.runCheckoutServerUpdate(controllerId, operationId),
      completionFailure,
    ]);
  } catch (error) {
    if (serverUpdateFailed) {
      const userInfo = (
        error as { userInfo?: Record<string, unknown> | null } | null
      )?.userInfo;
      if (userInfo) {
        delete userInfo.localizedMessage;
      }
    }
    throw error;
  } finally {
    active = false;
    subscription.remove();
  }
}

/**
 * Preview. Creates a native Checkout Session handle. Config is eager: fetch
 * the session client secret yourself, then create.
 *
 * The call runs on the client passed in and does not install that client.
 * On iOS, Checkout uses that client's `STPAPIClient`, and Apple Pay uses that
 * client's merchant identifier. iOS still looks up card numbers with the
 * installed client. On Android, install that client first. A client that
 * differs from the installed one fails with `stripeErrorCode: 'client_mismatch'`.
 *
 * Several controllers may live at once. Checkout is not limited by the
 * one-live-sheet rule.
 *
 * Import from `@stripe/react-native-payments/checkout`.
 *
 * @param client Stripe client instance.
 * @param options Session secret and Payment Element configuration.
 * @returns A controller tied to a single Checkout Session.
 * @throws {StripeError} If the client is missing or Checkout cannot be created.
 * @example
 * ```ts
 * const checkout = await createCheckout(client, {
 *   clientSecret: 'cs_..._secret_...',
 *   returnURL: 'myapp://stripe-redirect',
 *   merchantDisplayName: 'Example Ltd.',
 *   paymentElement: {},
 * });
 * await checkout.paymentElement?.present();
 * const result = await checkout.confirm();
 * ```
 *
 * @beta
 */
export async function createCheckout(
  client: StripeClient,
  options: CreateCheckoutOptions
): Promise<CheckoutController> {
  if ((client as StripeClient | null) == null) {
    throw new FailedError(MISSING_CLIENT);
  }
  const sdk = nativeSdk();
  const controllerId = createCheckoutBridgeId();
  let status: CheckoutControllerStatus = 'ready';
  let session: CheckoutSession | undefined;
  let destroyPromise: Promise<void> | undefined;
  const live: { current: CheckoutController | null } = { current: null };
  const updateSubscription = addCheckoutControllerListener(
    controllerId,
    (update) => {
      if (status === 'destroyed') {
        return;
      }
      const nextStatus = controllerStatus(update.status);
      if (nextStatus != null) {
        status = nextStatus;
      }
      const nextSession = asRecord(update.session);
      if (nextSession != null) {
        session = nextSession as CheckoutSession;
      }
      if (live.current != null) {
        notifyCheckoutBinding(live.current);
      }
    }
  );
  const expressResultSubscription =
    options.expressCheckoutElement != null
      ? addCheckoutExpressResultListener(controllerId, (result) => {
          options.expressCheckoutElement?.onResult(toCheckoutResult(result));
        })
      : undefined;
  const removeListeners = () => {
    updateSubscription.remove();
    expressResultSubscription?.remove();
  };

  const assertActive = () => {
    if (status === 'destroyed') {
      throw new FailedError(DESTROYED);
    }
  };

  try {
    const result = await sdk.createCheckout(
      nativeOptions(options) as never,
      controllerId,
      resolveClientArgs(client),
      true
    );
    const created = asRecord(result);
    if (hasError(result)) {
      throw asStripeError(result);
    }
    const initialSession = created?.session;
    if (typeof initialSession !== 'object' || initialSession == null) {
      await sdk.destroyCheckout(controllerId);
      throw new FailedError(MISSING_SESSION);
    }
    session = (session ?? initialSession) as CheckoutSession;

    const perform = async <T>(operation: () => Promise<T>): Promise<T> => {
      assertActive();
      try {
        const value = await operation();
        assertActive();
        return value;
      } catch (error) {
        throw asStripeError(error);
      }
    };

    const paymentElement: CheckoutPaymentElement | null =
      options.paymentElement != null
        ? {
            present: () =>
              perform(() => sdk.presentCheckoutPaymentElement(controllerId)),
          }
        : null;
    const currencySelectorElement: CheckoutCurrencySelectorElement | null =
      options.currencySelectorElement != null &&
      created?.isCurrencySelectorAvailable === true
        ? {}
        : null;
    const expressCheckoutHandle: CheckoutExpressCheckoutElement | null =
      options.expressCheckoutElement != null ? {} : null;

    const controller: CheckoutController = {
      get status() {
        return status;
      },
      get session() {
        return session as CheckoutSession;
      },
      paymentElement,
      currencySelectorElement,
      get expressCheckoutElement() {
        return expressCheckoutHandle != null &&
          hasAvailableExpressWallet(session)
          ? expressCheckoutHandle
          : null;
      },
      updateEmail: (email) =>
        perform(() => sdk.updateCheckoutEmail(controllerId, email)),
      updateShippingAddress: (params) =>
        perform(() =>
          sdk.updateCheckoutShippingAddress(controllerId, params as never)
        ),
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
        if (status === 'destroyed') {
          return failedResult(new FailedError(DESTROYED));
        }
        try {
          return toCheckoutResult(await sdk.confirmCheckout(controllerId));
        } catch (error) {
          return failedResult(error);
        }
      },
      destroy: () => {
        if (destroyPromise) {
          return destroyPromise;
        }
        if (status === 'destroyed') {
          return Promise.resolve();
        }
        status = 'destroyed';
        removeListeners();
        if (live.current != null) {
          notifyCheckoutBinding(live.current);
        }
        destroyPromise = sdk.destroyCheckout(controllerId).catch((error) => {
          throw asStripeError(error);
        });
        return destroyPromise;
      },
    };
    live.current = controller;
    attachCheckoutBinding(controller, {
      controllerId,
      paymentElement,
      currencySelectorElement,
      expressCheckoutElement: expressCheckoutHandle,
    });
    return controller;
  } catch (error) {
    removeListeners();
    throw asStripeError(error);
  }
}
