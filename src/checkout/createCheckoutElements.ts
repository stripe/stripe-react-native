import type {
  CheckoutElements,
  CheckoutCurrencySelectorElement,
  CheckoutPaymentElement,
  ExpressCheckoutElement,
} from '../types/CheckoutElements';
import type { StripeError } from '../types/Errors';
import { runServerUpdate } from './runServerUpdate';
import NativeStripePayments from '../nativeStripePayments';

type CheckoutCreateOptions = Omit<
  CheckoutElements.CreateOptions,
  'expressCheckoutElement'
> & {
  expressCheckoutElement?: Omit<
    CheckoutElements.ExpressCheckoutElementConfiguration,
    'onResult'
  >;
};

import {
  addCheckoutControllerListener,
  addCheckoutControllerSelectionListener,
  addCheckoutExpressResultListener,
  createCheckoutBridgeId,
} from './CheckoutControllerEventEmitter';

const expressCheckoutElementIds = new WeakMap<ExpressCheckoutElement, string>();

/** Resolves an Express Checkout Element owned by a Checkout controller. */
export function getCheckoutExpressCheckoutElementId(
  element: ExpressCheckoutElement
): string {
  const id = expressCheckoutElementIds.get(element);
  if (!id) {
    throw new Error('Express Checkout Element was not created by this SDK.');
  }
  return id;
}

const paymentElementIds = new WeakMap<CheckoutPaymentElement, string>();
const currencySelectorElementIds = new WeakMap<
  CheckoutCurrencySelectorElement,
  string
>();

/** Resolves a Currency Selector Element owned by a Checkout controller. */
export function getCheckoutCurrencySelectorElementId(
  element: CheckoutCurrencySelectorElement
): string {
  const id = currencySelectorElementIds.get(element);
  if (!id) {
    throw new Error('Currency Selector Element was not created by this SDK.');
  }
  return id;
}

/** Resolves a Payment Element owned by a Checkout controller. */
export function getCheckoutPaymentElementId(
  element: CheckoutPaymentElement
): string {
  const id = paymentElementIds.get(element);
  if (!id) {
    throw new Error('Payment Element was not created by this SDK.');
  }
  return id;
}

const CHECKOUT_DESTROYED_MESSAGE = 'This Checkout controller was destroyed.';

type CheckoutOperationError = Error & StripeError<CheckoutElements.ErrorCode>;

const checkoutErrorCodes = new Set<CheckoutElements.ErrorCode>([
  'Failed',
  'InvalidClientSecret',
  'SessionNotOpen',
  'SheetCurrentlyPresented',
  'Timeout',
  'Canceled',
]);

function checkoutError(
  code: CheckoutElements.ErrorCode,
  message: string
): CheckoutOperationError {
  const error = new Error(message) as CheckoutOperationError;
  error.code = code;
  return error;
}

/** A native promise rejection, which carries extra error details in `userInfo`. */
type NativeRejection = Error & {
  userInfo?: { localizedMessage?: unknown } | null;
};

/**
 * Preserves native error codes, wraps untyped bridge failures, and exposes
 * native Checkout's customer-facing message as `localizedMessage`.
 */
export function normalizeCheckoutError(error: unknown): CheckoutOperationError {
  if (error instanceof Error) {
    const code = (error as Partial<CheckoutOperationError>).code;
    const normalized =
      code && checkoutErrorCodes.has(code)
        ? (error as CheckoutOperationError)
        : checkoutError('Failed', error.message);
    const localizedMessage = (error as NativeRejection).userInfo
      ?.localizedMessage;
    if (typeof localizedMessage === 'string') {
      normalized.localizedMessage = localizedMessage;
    }
    return normalized;
  }
  return checkoutError('Failed', String(error));
}

function hasAvailableExpressWallet(
  session: CheckoutElements.Session | undefined
): boolean {
  return Object.values(
    session?.availableExpressCheckoutPaymentMethods ?? {}
  ).some((method) => method.available);
}

function nativeCreateOptions(
  options: CheckoutElements.CreateOptions
): CheckoutCreateOptions {
  const { expressCheckoutElement, ...rest } = options;
  const nativeOptions: CheckoutCreateOptions = { ...rest };
  if (expressCheckoutElement) {
    // Payment callbacks stay in JS; only data crosses the native bridge.
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { onResult: _onResult, ...configuration } = expressCheckoutElement;
    nativeOptions.expressCheckoutElement = configuration;
  }
  const rowSelectionBehavior = options.paymentElement?.rowSelectionBehavior;
  if (rowSelectionBehavior && rowSelectionBehavior.type !== 'default') {
    nativeOptions.paymentElement = {
      ...options.paymentElement,
      rowSelectionBehavior: { type: rowSelectionBehavior.type },
    };
  }
  return nativeOptions;
}

/**
 * Creates a controller for one Checkout Session. The caller owns the
 * controller lifecycle and must destroy it when it is no longer needed.
 *
 * @remarks
 * This API is in private preview and can change without notice.
 *
 * @CheckoutSessionPrivatePreview
 */
export async function createCheckoutElements(
  options: CheckoutElements.CreateOptions
): Promise<CheckoutElements> {
  return createCheckoutController(options);
}

/** Creates a controller and reports its native state changes to useCheckoutElements. */
export async function createCheckoutController(
  options: CheckoutElements.CreateOptions,
  onUpdate?: (controller: CheckoutElements) => void
): Promise<CheckoutElements> {
  const controllerId = createCheckoutBridgeId();
  let status: CheckoutElements['status'] = 'ready';
  let session: CheckoutElements.Session | undefined;
  let destroyPromise: Promise<void> | undefined;
  let controller: CheckoutElements | undefined;
  // Subscribe before creating native so initial updates cannot be lost.
  const subscription = addCheckoutControllerListener(controllerId, (update) => {
    if (status !== 'destroyed') {
      status = update.status;
      session = update.session;
      if (controller) {
        onUpdate?.(controller);
      }
    }
  });
  const selectionSubscription = addCheckoutControllerSelectionListener(
    controllerId,
    options.paymentElement?.rowSelectionBehavior?.type === 'immediateAction'
      ? options.paymentElement.rowSelectionBehavior.onSelectPaymentOption
      : undefined
  );
  const expressResultSubscription = options.expressCheckoutElement
    ? addCheckoutExpressResultListener(
        controllerId,
        options.expressCheckoutElement.onResult
      )
    : undefined;
  try {
    // Keep handle availability consistent if options change during native creation.
    const isPaymentElementConfigured = Boolean(options.paymentElement);
    const isShippingAddressElementConfigured = Boolean(
      options.shippingAddressElement
    );
    const result = await NativeStripePayments.createCheckout(
      nativeCreateOptions(options),
      controllerId,
      null,
      true
    );
    session ??= result.session;

    const assertActive = () => {
      if (status === 'destroyed') {
        throw checkoutError('Failed', CHECKOUT_DESTROYED_MESSAGE);
      }
    };
    const invokeIfActive = async <T>(
      operation: () => Promise<T>
    ): Promise<T> => {
      assertActive();
      try {
        return await operation();
      } catch (error) {
        throw normalizeCheckoutError(error);
      }
    };
    const performOperation = async <T>(
      operation: () => Promise<T>
    ): Promise<T> => {
      const operationResult = await invokeIfActive(operation);
      assertActive();
      return operationResult;
    };

    const paymentElement = isPaymentElementConfigured
      ? {
          present: () =>
            performOperation(async () => {
              await NativeStripePayments.presentCheckoutPaymentElement(
                controllerId
              );
            }),
        }
      : null;
    // Shipping collection is opt-in, matching the native Checkout configuration.
    const shippingAddressElement = isShippingAddressElementConfigured
      ? {
          present: () =>
            performOperation(async () => {
              await NativeStripePayments.presentCheckoutShippingAddressElement(
                controllerId
              );
            }),
        }
      : null;
    const currencySelectorElement = result.isCurrencySelectorAvailable
      ? {}
      : null;

    const expressCheckoutElement = options.expressCheckoutElement ? {} : null;

    controller = {
      get status() {
        return status;
      },
      get session() {
        return session!;
      },
      paymentElement,
      shippingAddressElement,
      currencySelectorElement,
      get expressCheckoutElement() {
        return expressCheckoutElement && hasAvailableExpressWallet(session)
          ? expressCheckoutElement
          : null;
      },
      updateEmail: (email) =>
        performOperation(() =>
          NativeStripePayments.updateCheckoutEmail(controllerId, email)
        ),
      updateShippingAddress: (params) =>
        performOperation(() =>
          NativeStripePayments.updateCheckoutShippingAddress(
            controllerId,
            params
          )
        ),
      applyPromotionCode: (promotionCode) =>
        performOperation(() =>
          NativeStripePayments.applyCheckoutPromotionCode(
            controllerId,
            promotionCode.trim()
          )
        ),
      removePromotionCode: () =>
        performOperation(() =>
          NativeStripePayments.removeCheckoutPromotionCode(controllerId)
        ),
      runServerUpdate: (serverUpdate) =>
        performOperation(() => runServerUpdate(controllerId, serverUpdate)),
      clearPaymentOption: () =>
        performOperation(() =>
          NativeStripePayments.clearCheckoutPaymentOption(controllerId)
        ),
      clearLocalCustomerData: () =>
        performOperation(() =>
          NativeStripePayments.clearCheckoutLocalCustomerData()
        ),
      confirm: () =>
        invokeIfActive(() =>
          NativeStripePayments.confirmCheckout(controllerId)
        ),
      destroy: () => {
        if (destroyPromise) {
          return destroyPromise;
        }
        if (status === 'destroyed') {
          return Promise.resolve();
        }

        status = 'destroyed';
        subscription.remove();
        selectionSubscription.remove();
        expressResultSubscription?.remove();
        destroyPromise = Promise.resolve().then(() =>
          NativeStripePayments.destroyCheckout(controllerId)
        );
        return destroyPromise;
      },
    };
    if (paymentElement) {
      paymentElementIds.set(paymentElement, controllerId);
    }
    if (currencySelectorElement) {
      currencySelectorElementIds.set(currencySelectorElement, controllerId);
    }
    if (expressCheckoutElement) {
      expressCheckoutElementIds.set(expressCheckoutElement, controllerId);
    }
    return controller!;
  } catch (error) {
    subscription.remove();
    selectionSubscription.remove();
    expressResultSubscription?.remove();
    // Initialization failures expose the same error shape as other operations.
    throw normalizeCheckoutError(error);
  }
}
