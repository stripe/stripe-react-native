import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
const MISSING_CONFIGURATION_KEY_WARNING =
  '[@stripe/react-native-payments] usePaymentMethodMessaging received a new getConfiguration without configurationKey. Without configurationKey, the first configuration stays.';

/** Preview. May be removed. */
export type UsePaymentMethodMessagingOptions = {
  getConfiguration: () => Promise<CreatePaymentMethodMessagingOptions>;
  configurationKey?: unknown;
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

function configurationFingerprint(
  options: CreatePaymentMethodMessagingOptions
): string {
  return JSON.stringify({
    amount: options.amount,
    currency: options.currency,
    locale: options.locale ?? null,
    country: options.country ?? null,
    paymentMethodTypes: options.paymentMethodTypes ?? null,
  });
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
  const previousGetConfiguration = useRef(options.getConfiguration);
  const warnedMissingConfigurationKey = useRef(false);
  const loadToken = useRef(0);
  const reloadWaiters = useRef<Array<() => void>>([]);
  const seenConfiguration = useRef<string | null>(null);
  const acceptedFingerprint = useRef<string | null>(null);
  const adoptedOnly = useRef(false);
  const configEpoch = useRef(0);
  const loadInFlight = useRef(false);
  const thrownMessage = useRef<string | null>(null);
  const skipConfigurationWatch = useRef(true);
  const [generation, setGeneration] = useState(0);
  const requestKeyRef = useRef({ client, enabled, generation });
  requestKeyRef.current = { client, enabled, generation };
  const [committed, setCommitted] = useState(() => ({
    client,
    enabled,
    generation,
    status: (enabled ? 'loading' : 'idle') as PaymentMethodMessagingHookStatus,
  }));
  const keyMatches =
    committed.client === client &&
    committed.enabled === enabled &&
    committed.generation === generation;
  const status: PaymentMethodMessagingHookStatus = !enabled
    ? 'idle'
    : keyMatches
      ? committed.status
      : 'loading';
  const [error, setError] = useState<Error | null>(null);
  const [controller, setController] =
    useState<PaymentMethodMessagingController | null>(null);

  const setStatus = useCallback((next: PaymentMethodMessagingHookStatus) => {
    const key = requestKeyRef.current;
    setCommitted((previous) => {
      if (
        previous.client === key.client &&
        previous.enabled === key.enabled &&
        previous.generation === key.generation &&
        previous.status === next
      ) {
        return previous;
      }
      return {
        client: key.client,
        enabled: key.enabled,
        generation: key.generation,
        status: next,
      };
    });
  }, []);

  const settleReload = () => {
    const waiters = reloadWaiters.current;
    reloadWaiters.current = [];
    waiters.forEach((resolve) => resolve());
  };

  useEffect(() => {
    if (previousGetConfiguration.current === options.getConfiguration) {
      return;
    }
    previousGetConfiguration.current = options.getConfiguration;
    if (
      warnedMissingConfigurationKey.current ||
      !__DEV__ ||
      options.configurationKey !== undefined
    ) {
      return;
    }
    warnedMissingConfigurationKey.current = true;
    console.warn(MISSING_CONFIGURATION_KEY_WARNING);
  }, [options.getConfiguration, options.configurationKey]);

  useEffect(() => {
    if (skipConfigurationWatch.current) {
      skipConfigurationWatch.current = false;
      return;
    }
    let alive = true;
    void (async () => {
      let configuration: CreatePaymentMethodMessagingOptions;
      try {
        configuration = await getConfigurationRef.current();
      } catch (caught) {
        if (!alive) {
          return;
        }
        const next =
          caught instanceof Error ? caught : new FailedError(LOAD_FAILED);
        if (thrownMessage.current === next.message) {
          return;
        }
        thrownMessage.current = next.message;
        acceptedFingerprint.current = null;
        seenConfiguration.current = null;
        adoptedOnly.current = false;
        configEpoch.current += 1;
        setGeneration((value) => value + 1);
        return;
      }
      if (!alive) {
        return;
      }
      const fingerprint = configurationFingerprint(configuration);
      if (seenConfiguration.current == null && loadInFlight.current) {
        acceptedFingerprint.current = fingerprint;
        adoptedOnly.current = true;
        return;
      }
      const baseline = acceptedFingerprint.current ?? seenConfiguration.current;
      if (baseline === fingerprint) {
        return;
      }
      thrownMessage.current = null;
      acceptedFingerprint.current = fingerprint;
      adoptedOnly.current = false;
      configEpoch.current += 1;
      setGeneration((value) => value + 1);
    })();
    return () => {
      alive = false;
    };
  }, [options.configurationKey]);

  useEffect(() => {
    const token = ++loadToken.current;
    const epoch = configEpoch.current;
    if (!enabled) {
      loadInFlight.current = false;
      setStatus('idle');
      setError(null);
      setController(null);
      settleReload();
      return;
    }
    let alive = true;
    let unsubscribe = () => {};
    let created: PaymentMethodMessagingController | null = null;
    loadInFlight.current = true;
    setStatus('loading');
    setError(null);
    void (async () => {
      try {
        if (client == null) {
          throw new FailedError(MISSING_CLIENT);
        }
        const configuration = await getConfigurationRef.current();
        if (
          !alive ||
          loadToken.current !== token ||
          configEpoch.current !== epoch
        ) {
          return;
        }
        const fingerprint = configurationFingerprint(configuration);
        // A fingerprint adopted while this load is already in flight is the
        // only one that invalidates the configuration just fetched. The
        // fingerprint stored by the previous load must not cancel reload
        // before the next element is created.
        if (
          adoptedOnly.current &&
          acceptedFingerprint.current != null &&
          acceptedFingerprint.current !== fingerprint
        ) {
          configEpoch.current += 1;
          setGeneration((value) => value + 1);
          return;
        }
        acceptedFingerprint.current = fingerprint;
        adoptedOnly.current = false;
        created = await paymentMethodMessaging.createPaymentMethodMessaging(
          client,
          configuration
        );
        if (
          !alive ||
          loadToken.current !== token ||
          configEpoch.current !== epoch
        ) {
          await created.destroy();
          return;
        }
        seenConfiguration.current = fingerprint;
        thrownMessage.current = null;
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
        if (
          !alive ||
          loadToken.current !== token ||
          configEpoch.current !== epoch
        ) {
          return;
        }
        const next =
          caught instanceof Error ? caught : new FailedError(LOAD_FAILED);
        thrownMessage.current = next.message;
        setController(null);
        setError(next);
        setStatus('error');
        const retryAdopted =
          adoptedOnly.current && seenConfiguration.current == null;
        adoptedOnly.current = false;
        seenConfiguration.current = null;
        if (retryAdopted) {
          acceptedFingerprint.current = null;
          configEpoch.current += 1;
          setGeneration((value) => value + 1);
        }
      } finally {
        if (loadToken.current === token) {
          loadInFlight.current = false;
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
  }, [client, enabled, generation, setStatus]);

  const reload = useCallback(() => {
    if (!enabledRef.current) {
      return Promise.reject(new FailedError(DISABLED));
    }
    return new Promise<void>((resolve) => {
      reloadWaiters.current.push(resolve);
      setGeneration((value) => value + 1);
    });
  }, []);

  const aligned = enabled && keyMatches;
  const visibleController =
    aligned && controller?.status !== 'destroyed' ? controller : null;

  return useMemo(
    () => ({
      status,
      error: aligned && status === 'error' ? error : null,
      reload,
      controller: visibleController,
    }),
    [aligned, error, reload, status, visibleController]
  );
}
