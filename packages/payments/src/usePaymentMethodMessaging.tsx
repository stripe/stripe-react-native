import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FailedError,
  useStripeClient,
  type StripeClient,
} from '@stripe/react-native-core';
import * as paymentMethodMessaging from './paymentMethodMessaging';
import type {
  CreatePaymentMethodMessagingOptions,
  PaymentMethodMessagingController,
  PaymentMethodMessagingHookStatus,
} from './paymentMethodMessaging';

const DISABLED = 'Payment method messaging is disabled.';
const MISSING_CLIENT =
  'usePaymentMethodMessaging requires a StripeClient. Pass { client } or mount StripeClientProvider.';
const LOAD_FAILED = 'The operation failed';

/** Preview. May be removed. */
export type UsePaymentMethodMessagingOptions = {
  getConfiguration: () => Promise<CreatePaymentMethodMessagingOptions>;
  client?: StripeClient;
  enabled?: boolean;
};

/** Preview. May be removed. */
export type UsePaymentMethodMessagingResult = {
  status: PaymentMethodMessagingHookStatus;
  error: Error | null;
  reload: () => Promise<void>;
  controller: PaymentMethodMessagingController | null;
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

/** Preview. May be removed. */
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
  const loadToken = useRef(0);
  const reloadWaiters = useRef<Array<() => void>>([]);
  const [generation, setGeneration] = useState(0);
  const [status, setStatus] = useState<PaymentMethodMessagingHookStatus>(
    enabled ? 'loading' : 'idle'
  );
  const [error, setError] = useState<Error | null>(null);
  const [controller, setController] =
    useState<PaymentMethodMessagingController | null>(null);

  const settleReload = () => {
    const waiters = reloadWaiters.current;
    reloadWaiters.current = [];
    waiters.forEach((resolve) => resolve());
  };

  useEffect(() => {
    const token = ++loadToken.current;
    if (!enabled) {
      setStatus('idle');
      setError(null);
      setController(null);
      settleReload();
      return;
    }
    let alive = true;
    let unsubscribe = () => {};
    let created: PaymentMethodMessagingController | null = null;
    setStatus('loading');
    setError(null);
    void (async () => {
      try {
        if (client == null) {
          throw new FailedError(MISSING_CLIENT);
        }
        const configuration = await getConfigurationRef.current();
        if (!alive) {
          return;
        }
        created = await paymentMethodMessaging.createPaymentMethodMessaging(
          client,
          configuration
        );
        if (!alive || loadToken.current !== token) {
          await created.destroy();
          return;
        }
        const current = created;
        unsubscribe = paymentMethodMessaging
          .messagingBinding(current)!
          .subscribe(() => {
            setStatus(hookStatus(current));
            setError(current.error);
          });
        setController(current);
        setStatus(hookStatus(current));
        setError(current.error);
      } catch (caught) {
        if (!alive || loadToken.current !== token) {
          return;
        }
        setController(null);
        setError(
          caught instanceof Error ? caught : new FailedError(LOAD_FAILED)
        );
        setStatus('error');
      } finally {
        if (loadToken.current === token) {
          settleReload();
        }
      }
    })();
    return () => {
      alive = false;
      unsubscribe();
      if (created) {
        void created.destroy();
      }
    };
  }, [client, enabled, generation]);

  const reload = useCallback(() => {
    if (!enabledRef.current) {
      return Promise.reject(new FailedError(DISABLED));
    }
    return new Promise<void>((resolve) => {
      reloadWaiters.current.push(resolve);
      setGeneration((value) => value + 1);
    });
  }, []);

  return {
    status: enabled ? status : 'idle',
    error: enabled && status === 'error' ? error : null,
    reload,
    controller: enabled ? controller : null,
  };
}
