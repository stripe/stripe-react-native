import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FailedError,
  useStripeClient,
  type StripeClient,
} from '@stripe/react-native-core';
import { asError, useNativeController } from './internal/useNativeController';
import {
  createPaymentMethodMessaging,
  messagingBinding,
  type CreatePaymentMethodMessagingOptions,
  type PaymentMethodMessagingController,
} from './paymentMethodMessaging';

const DISABLED = 'Payment method messaging is disabled.';
const MISSING_CLIENT =
  'usePaymentMethodMessaging requires a StripeClient. Pass { client } or mount StripeClientProvider.';

/**
 * Preview. Status of `usePaymentMethodMessaging`. `idle` means `enabled` is false.
 *
 * @beta
 */
export type PaymentMethodMessagingHookStatus =
  | 'idle'
  | 'loading'
  | 'loaded'
  | 'no_content'
  | 'error';

/**
 * Preview. Options for `usePaymentMethodMessaging`.
 *
 * @beta
 */
export type UsePaymentMethodMessagingOptions = {
  /** Loads the amount, currency, and other messaging options. */
  getConfiguration: () => Promise<CreatePaymentMethodMessagingOptions>;
  /** Defaults to the client from `StripeClientProvider`. */
  client?: StripeClient;
  enabled?: boolean;
};

/**
 * Preview. Result of `usePaymentMethodMessaging`. `status` is `idle` when `enabled` is false, and reaches `loaded` or `no_content` only once `PaymentMethodMessagingElement` is mounted with this result. Call `reload` after the amount or currency changes. It rejects while `enabled` is false.
 *
 * @beta
 */
export type UsePaymentMethodMessagingResult = {
  status: PaymentMethodMessagingHookStatus;
  error: Error | null;
  reload: () => Promise<void>;
  controller: PaymentMethodMessagingController | null;
};

type ReloadFailure = {
  controller: PaymentMethodMessagingController;
  error: Error;
};

function hookStatus(
  controller: PaymentMethodMessagingController
): PaymentMethodMessagingHookStatus {
  if (controller.error) {
    return 'error';
  }
  if (controller.status === 'destroyed') {
    return 'loading';
  }
  return controller.status;
}

/**
 * Preview. Creates and keeps a controller for `PaymentMethodMessagingElement`. Native loads messaging only while that element is mounted with this result, so `status` stays `loading` until then: don't wait for `loaded` to mount it, and keep it mounted. Hide it only when `status` is `no_content`. Creating the controller does not install the client. The element runs on the client passed in, or on the client from `StripeClientProvider`. On iOS that is the call's client. On Android a client that differs from the installed one fails with `stripeErrorCode: 'client_mismatch'`. On Android, if that happens after the provider's client changes, call `reload()`. `enabled: false` leaves `status` at `idle`, and `reload` rejects. Call `reload` after the amount or currency changes.
 *
 * @beta
 */
export function usePaymentMethodMessaging(
  options: UsePaymentMethodMessagingOptions
): UsePaymentMethodMessagingResult {
  const contextClient = useStripeClient();
  const client = options.client ?? contextClient;
  const enabled = options.enabled !== false;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const getConfigurationRef = useRef(options.getConfiguration);
  getConfigurationRef.current = options.getConfiguration;
  const controllerRef = useRef<PaymentMethodMessagingController | null>(null);
  const reloadId = useRef(0);
  const [reloadFailure, setReloadFailure] = useState<ReloadFailure | null>(
    null
  );
  const [, setTick] = useState(0);

  const native = useNativeController(async () => {
    if (!enabledRef.current) {
      throw new FailedError(DISABLED);
    }
    if (client == null) {
      throw new FailedError(MISSING_CLIENT);
    }
    const configuration = await getConfigurationRef.current();
    return createPaymentMethodMessaging(client, configuration);
  }, [client, enabled]);
  const recreate = native.reload;

  controllerRef.current = native.controller;

  useEffect(() => {
    const controller = native.controller;
    if (controller == null) {
      return;
    }
    const binding = messagingBinding(controller);
    if (binding == null) {
      return;
    }
    return binding.subscribe(() => {
      setTick((value) => value + 1);
    });
  }, [native.controller]);

  const reload = useCallback(async () => {
    if (!enabledRef.current) {
      throw new FailedError(DISABLED);
    }
    const id = ++reloadId.current;
    const current = controllerRef.current;
    if (current == null) {
      setReloadFailure(null);
      await recreate();
      return;
    }
    try {
      const configuration = await getConfigurationRef.current();
      if (reloadId.current !== id || controllerRef.current !== current) {
        return;
      }
      await current.update(configuration);
      if (reloadId.current !== id || controllerRef.current !== current) {
        return;
      }
      setReloadFailure(null);
    } catch (caught) {
      if (reloadId.current !== id || controllerRef.current !== current) {
        return;
      }
      setReloadFailure({ controller: current, error: asError(caught) });
    }
  }, [recreate]);

  const controller = enabled ? native.controller : null;
  const reloadError =
    reloadFailure != null && reloadFailure.controller === native.controller
      ? reloadFailure.error
      : null;
  const error = enabled
    ? (reloadError ?? native.error ?? native.controller?.error ?? null)
    : null;
  let status: PaymentMethodMessagingHookStatus = 'idle';
  if (enabled) {
    status = 'loading';
    if (error) {
      status = 'error';
    } else if (native.controller != null) {
      status = hookStatus(native.controller);
    }
  }

  return useMemo(
    () => ({
      status,
      error: status === 'error' ? error : null,
      reload,
      controller,
    }),
    [status, error, reload, controller]
  );
}
