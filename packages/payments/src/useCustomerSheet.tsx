import { useCallback, useEffect, useRef, useState } from 'react';
import { FailedError, useStripeClient } from '@stripe/react-native-core';
import { createCustomerSheet } from './customerSheet';
import type {
  CustomerSheetController,
  CustomerSheetHookStatus,
  CustomerSheetResult,
  PresentCustomerSheetOptions,
  UseCustomerSheetOptions,
} from './types/customerSheet';

const DISABLED = 'Customer Sheet is disabled.';
const NOT_READY = 'Customer Sheet is not ready.';
const MISSING_CLIENT =
  'useCustomerSheet requires a StripeClient. Pass { client } or mount StripeClientProvider.';

export function useCustomerSheet(options: UseCustomerSheetOptions): {
  status: CustomerSheetHookStatus;
  error: Error | null;
  reload: () => Promise<void>;
  present: (
    presentOptions?: PresentCustomerSheetOptions
  ) => Promise<CustomerSheetResult>;
  retrievePaymentOptionSelection: () => Promise<CustomerSheetResult>;
  controller: CustomerSheetController | null;
} {
  const contextClient = useStripeClient();
  const client = options.client ?? contextClient;
  const enabled = options.enabled !== false;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const getConfigurationRef = useRef(options.getConfiguration);
  getConfigurationRef.current = options.getConfiguration;
  const handleRef = useRef<CustomerSheetController | null>(null);
  const loadToken = useRef(0);
  const reloadWaiters = useRef<Array<() => void>>([]);
  const [generation, setGeneration] = useState(0);
  const requestKeyRef = useRef({ client, enabled, generation });
  requestKeyRef.current = { client, enabled, generation };
  const [committed, setCommitted] = useState(() => ({
    client,
    enabled,
    generation,
    status: (enabled ? 'loading' : 'idle') as CustomerSheetHookStatus,
  }));
  const keyMatches =
    committed.client === client &&
    committed.enabled === enabled &&
    committed.generation === generation;
  const status: CustomerSheetHookStatus = !enabled
    ? 'idle'
    : keyMatches
      ? committed.status
      : 'loading';
  const statusRef = useRef(status);
  statusRef.current = status;
  const [error, setError] = useState<Error | null>(null);
  const [controller, setController] = useState<CustomerSheetController | null>(
    null
  );

  const setLiveStatus = useCallback((next: CustomerSheetHookStatus) => {
    statusRef.current = next;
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
  const stillCurrent = useCallback(
    (current: CustomerSheetController, started: typeof requestKeyRef.current) =>
      handleRef.current === current &&
      requestKeyRef.current.client === started.client &&
      requestKeyRef.current.enabled === started.enabled &&
      requestKeyRef.current.generation === started.generation,
    []
  );

  const settleReload = () => {
    const waiters = reloadWaiters.current;
    reloadWaiters.current = [];
    waiters.forEach((resolve) => resolve());
  };

  useEffect(() => {
    const token = ++loadToken.current;
    if (!enabled) {
      setLiveStatus('idle');
      settleReload();
      return;
    }
    let alive = true;
    setLiveStatus('loading');
    setError(null);
    void (async () => {
      let created: CustomerSheetController | null = null;
      try {
        if (client == null) {
          throw new FailedError(MISSING_CLIENT);
        }
        const configuration = await getConfigurationRef.current();
        created = await createCustomerSheet(client, configuration);
        if (!alive) {
          await created.destroy();
          return;
        }
        handleRef.current = created;
        setController(created);
        setError(null);
        setLiveStatus('ready');
      } catch (caught) {
        if (created != null) {
          await created.destroy();
        }
        if (!alive) {
          return;
        }
        handleRef.current = null;
        setController(null);
        setError(
          caught instanceof Error
            ? caught
            : new FailedError('The operation failed')
        );
        setLiveStatus('error');
      } finally {
        if (loadToken.current === token) {
          settleReload();
        }
      }
    })();
    return () => {
      alive = false;
      const current = handleRef.current;
      handleRef.current = null;
      setController(null);
      if (current) {
        void current.destroy();
      }
    };
  }, [client, enabled, generation, setLiveStatus]);

  const rejectIfDisabled = useCallback((): void => {
    if (!enabledRef.current) {
      throw new FailedError(DISABLED);
    }
  }, []);

  const requireReady = useCallback((): CustomerSheetController => {
    rejectIfDisabled();
    const current = handleRef.current;
    if (current == null || statusRef.current !== 'ready') {
      throw new FailedError(NOT_READY);
    }
    return current;
  }, [rejectIfDisabled]);

  const present = useCallback(
    async (presentOptions?: PresentCustomerSheetOptions) => {
      const current = requireReady();
      const started = requestKeyRef.current;
      setLiveStatus('presenting');
      try {
        const result = await current.present(presentOptions);
        if (stillCurrent(current, started)) {
          setLiveStatus('ready');
        }
        return result;
      } catch (caught) {
        const failure = caught as Error;
        if (stillCurrent(current, started)) {
          setError(failure);
          setLiveStatus('error');
        }
        throw failure;
      }
    },
    [requireReady, setLiveStatus, stillCurrent]
  );

  const retrievePaymentOptionSelection = useCallback(async () => {
    const current = requireReady();
    return current.retrievePaymentOptionSelection();
  }, [requireReady]);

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
  return {
    status,
    error: aligned && status === 'error' ? error : null,
    reload,
    present,
    retrievePaymentOptionSelection,
    controller:
      aligned && controller?.status !== 'destroyed' ? controller : null,
  };
}
