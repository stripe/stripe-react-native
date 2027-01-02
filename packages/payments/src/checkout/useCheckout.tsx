import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FailedError,
  useStripeClient,
  type StripeClient,
} from '@stripe/react-native-core';
import { asError, useNativeController } from '../internal/useNativeController';
import { checkoutBinding } from './binding';
import { createCheckout } from './createCheckout';
import type {
  CheckoutController,
  CheckoutCurrencySelectorElement,
  CheckoutExpressCheckoutElement,
  CheckoutPaymentElement,
  CheckoutResult,
  CheckoutSession,
  CheckoutUpdateShippingAddressParams,
  CreateCheckoutOptions,
} from './types';

const DISABLED = 'Checkout is disabled.';
const STALE = 'Checkout load was replaced.';
const NOT_READY = 'Checkout has not loaded a controller.';
const MISSING_CLIENT =
  'useCheckout requires a StripeClient. Pass { client } or mount StripeClientProvider.';

/**
 * Preview. Status of `useCheckout`. `idle` means `enabled` is false.
 *
 * @beta
 */
export type UseCheckoutStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'updating'
  | 'confirming'
  | 'error';

/**
 * Preview. Options for `useCheckout`.
 *
 * @beta
 */
export type UseCheckoutOptions = {
  /** Loads the Checkout Session client secret and its configuration. */
  getConfiguration: () => Promise<CreateCheckoutOptions>;
  /** Defaults to the client from `StripeClientProvider`. */
  client?: StripeClient;
  enabled?: boolean;
};

/**
 * Preview. Result of `useCheckout`. The hook owns the native controller:
 * it destroys Checkout on reload, disable, and unmount.
 *
 * @beta
 */
export type UseCheckoutResult = {
  status: UseCheckoutStatus;
  session: CheckoutSession | null;
  paymentElement: CheckoutPaymentElement | null;
  currencySelectorElement: CheckoutCurrencySelectorElement | null;
  expressCheckoutElement: CheckoutExpressCheckoutElement | null;
  error: Error | null;
  reload: () => Promise<void>;
  updateEmail: (email: string | null) => Promise<void>;
  updateShippingAddress: (
    params: CheckoutUpdateShippingAddressParams
  ) => Promise<void>;
  applyPromotionCode: (promotionCode: string) => Promise<void>;
  removePromotionCode: () => Promise<void>;
  runServerUpdate: (serverUpdate: () => Promise<void>) => Promise<void>;
  clearPaymentOption: () => Promise<void>;
  confirm: () => Promise<CheckoutResult>;
};

function failedConfirm(message: string): CheckoutResult {
  return { status: 'failed', error: new FailedError(message) };
}

function hookStatus(
  enabled: boolean,
  nativeStatus: 'loading' | 'ready' | 'error',
  controller: CheckoutController | null,
  error: Error | null
): UseCheckoutStatus {
  if (!enabled) {
    return 'idle';
  }
  if (error != null || nativeStatus === 'error') {
    return 'error';
  }
  if (controller == null || nativeStatus === 'loading') {
    return 'loading';
  }
  if (controller.status === 'destroyed') {
    return 'error';
  }
  return controller.status;
}

/**
 * Preview. Loads a Checkout Session and exposes a ready-to-use controller.
 * Creating Checkout does not install the client. Checkout runs on the client
 * passed in, or on the client from `StripeClientProvider`. On iOS that is the
 * call's client. On Android a client that differs from the installed one fails
 * with `stripeErrorCode: 'client_mismatch'`. On Android, if that happens after
 * the provider's client changes, call `reload()`. `enabled: false` leaves `status`
 * at `idle`.
 * Call `reload` after the cart or the client secret changes. Changing
 * `getConfiguration` does not reload automatically.
 *
 * @beta
 */
export function useCheckout(options: UseCheckoutOptions): UseCheckoutResult {
  const contextClient = useStripeClient();
  const client = options.client ?? contextClient;
  const enabled = options.enabled !== false;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const getConfigurationRef = useRef(options.getConfiguration);
  getConfigurationRef.current = options.getConfiguration;
  const controllerRef = useRef<CheckoutController | null>(null);
  const createId = useRef(0);
  const [, setTick] = useState(0);

  useEffect(() => {
    return () => {
      createId.current += 1;
    };
  }, []);

  const native = useNativeController(async () => {
    const id = ++createId.current;
    if (!enabledRef.current) {
      throw new FailedError(DISABLED);
    }
    if (client == null) {
      throw new FailedError(MISSING_CLIENT);
    }
    const configuration = await getConfigurationRef.current();
    if (id !== createId.current) {
      throw new FailedError(STALE);
    }
    if (!enabledRef.current) {
      throw new FailedError(DISABLED);
    }
    return createCheckout(client, configuration);
  }, [client, enabled]);

  const controller = enabled ? native.controller : null;
  controllerRef.current = controller;

  useEffect(() => {
    const binding = checkoutBinding(native.controller);
    if (binding == null) {
      return;
    }
    const unsubscribe = binding.subscribe(() => {
      setTick((value) => value + 1);
    });
    setTick((value) => value + 1);
    return unsubscribe;
  }, [native.controller]);

  const currentController = useCallback(() => {
    const current = controllerRef.current;
    if (current == null || current.status === 'destroyed') {
      throw new FailedError(NOT_READY);
    }
    return current;
  }, []);

  const confirm = useCallback(async () => {
    const current = controllerRef.current;
    if (current == null || current.status === 'destroyed') {
      return failedConfirm(enabledRef.current ? NOT_READY : DISABLED);
    }
    return current.confirm();
  }, []);

  const error = enabled
    ? (native.error ??
      (controller?.status === 'destroyed'
        ? asError(new FailedError('The Checkout controller was destroyed.'))
        : null))
    : null;
  const status = hookStatus(enabled, native.status, controller, error);
  const ready =
    status === 'ready' || status === 'updating' || status === 'confirming';

  const methods = useMemo(
    () => ({
      reload: native.reload,
      updateEmail: async (email: string | null) =>
        currentController().updateEmail(email),
      updateShippingAddress: async (
        params: CheckoutUpdateShippingAddressParams
      ) => currentController().updateShippingAddress(params),
      applyPromotionCode: async (promotionCode: string) =>
        currentController().applyPromotionCode(promotionCode),
      removePromotionCode: async () =>
        currentController().removePromotionCode(),
      runServerUpdate: async (serverUpdate: () => Promise<void>) =>
        currentController().runServerUpdate(serverUpdate),
      clearPaymentOption: async () => currentController().clearPaymentOption(),
      confirm,
    }),
    [native.reload, currentController, confirm]
  );

  return {
    status,
    session: ready && controller != null ? controller.session : null,
    paymentElement:
      ready && controller != null ? controller.paymentElement : null,
    currencySelectorElement:
      ready && controller != null ? controller.currencySelectorElement : null,
    expressCheckoutElement:
      ready && controller != null ? controller.expressCheckoutElement : null,
    error: status === 'error' ? error : null,
    ...methods,
  };
}
