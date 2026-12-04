import { useCallback, useEffect, useRef, useState } from 'react';
import { FailedError, useStripeClient } from '@stripe/react-native-core';
import { createAddressSheet } from './addressSheet';
import type {
  AddressSheetController,
  AddressSheetHookStatus,
  AddressSheetResult,
  PresentAddressSheetOptions,
  UseAddressSheetOptions,
} from './types/addressSheet';

const DISABLED = 'Address Sheet is disabled.';
const NOT_READY = 'Address Sheet is not ready.';
const MISSING_CLIENT =
  'useAddressSheet requires a StripeClient. Pass { client } or mount StripeClientProvider.';

export function useAddressSheet(options: UseAddressSheetOptions): {
  status: AddressSheetHookStatus;
  error: Error | null;
  reload: () => Promise<void>;
  present: (
    presentOptions?: PresentAddressSheetOptions
  ) => Promise<AddressSheetResult>;
  controller: AddressSheetController | null;
} {
  const contextClient = useStripeClient();
  const client = options.client ?? contextClient;
  const enabled = options.enabled !== false;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const getConfigurationRef = useRef(options.getConfiguration);
  getConfigurationRef.current = options.getConfiguration;
  const handleRef = useRef<AddressSheetController | null>(null);
  const loadToken = useRef(0);
  const reloadWaiters = useRef<Array<() => void>>([]);
  const [generation, setGeneration] = useState(0);
  const [status, setStatus] = useState<AddressSheetHookStatus>(
    enabled ? 'loading' : 'idle'
  );
  const statusRef = useRef(status);
  const [error, setError] = useState<Error | null>(null);
  const [controller, setController] = useState<AddressSheetController | null>(
    null
  );

  const setLiveStatus = useCallback((next: AddressSheetHookStatus) => {
    statusRef.current = next;
    setStatus(next);
  }, []);

  const settleReload = () => {
    const waiters = reloadWaiters.current;
    reloadWaiters.current = [];
    waiters.forEach((resolve) => resolve());
  };

  useEffect(() => {
    const token = ++loadToken.current;
    if (!enabled) {
      settleReload();
      return;
    }
    let alive = true;
    setLiveStatus('loading');
    setError(null);
    void (async () => {
      let created: AddressSheetController | null = null;
      try {
        if (client == null) {
          throw new FailedError(MISSING_CLIENT);
        }
        const configuration = await getConfigurationRef.current();
        created = await createAddressSheet(client, configuration);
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

  const requireReady = useCallback((): AddressSheetController => {
    rejectIfDisabled();
    const current = handleRef.current;
    if (current == null || statusRef.current !== 'ready') {
      throw new FailedError(NOT_READY);
    }
    return current;
  }, [rejectIfDisabled]);

  const present = useCallback(
    async (presentOptions?: PresentAddressSheetOptions) => {
      const current = requireReady();
      setLiveStatus('presenting');
      try {
        const result = await current.present(presentOptions);
        setLiveStatus('ready');
        return result;
      } catch (caught) {
        const failure = caught as Error;
        setError(failure);
        setLiveStatus('error');
        throw failure;
      }
    },
    [requireReady, setLiveStatus]
  );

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
    present,
    controller: enabled ? controller : null,
  };
}
