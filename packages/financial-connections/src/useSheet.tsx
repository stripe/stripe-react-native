import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FailedError,
  useStripeClient,
  type StripeClient,
} from '@stripe/react-native-core';
import type { SheetStatus } from './types';

const FAILED = 'The operation failed';

export function useConfiguredSheet<TConfig, TResult>(
  hookName: string,
  options: {
    client?: StripeClient;
    enabled?: boolean;
    getConfiguration: () => Promise<TConfig>;
  },
  presentSheet: (
    client: StripeClient,
    configuration: TConfig
  ) => Promise<TResult>
): {
  status: SheetStatus;
  error: Error | null;
  reload: () => Promise<void>;
  present: () => Promise<TResult>;
} {
  const disabledMessage = `${hookName} is disabled.`;
  const notReadyMessage = `${hookName} is not ready.`;
  const missingClientMessage = `${hookName} requires a StripeClient. Pass { client } or mount StripeClientProvider.`;
  const contextClient = useStripeClient();
  const client = options.client ?? contextClient;
  const enabled = options.enabled !== false;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const clientRef = useRef(client);
  clientRef.current = client;
  const getConfigurationRef = useRef(options.getConfiguration);
  getConfigurationRef.current = options.getConfiguration;
  const configRef = useRef<TConfig | null>(null);
  const loadToken = useRef(0);
  const reloadWaiters = useRef<Array<() => void>>([]);
  const [generation, setGeneration] = useState(0);
  const [status, setStatus] = useState<SheetStatus>(
    enabled ? 'loading' : 'idle'
  );
  const statusRef = useRef(status);
  const [error, setError] = useState<Error | null>(null);

  const setLiveStatus = useCallback((next: SheetStatus) => {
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
      configRef.current = null;
      settleReload();
      return;
    }
    let alive = true;
    configRef.current = null;
    setLiveStatus('loading');
    setError(null);
    void (async () => {
      try {
        if (client == null) {
          throw new FailedError(missingClientMessage);
        }
        const configuration = await getConfigurationRef.current();
        if (!alive || loadToken.current !== token) {
          return;
        }
        configRef.current = configuration;
        setError(null);
        setLiveStatus('ready');
      } catch (caught) {
        if (!alive || loadToken.current !== token) {
          return;
        }
        configRef.current = null;
        setError(caught instanceof Error ? caught : new FailedError(FAILED));
        setLiveStatus('error');
      } finally {
        if (loadToken.current === token) {
          settleReload();
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [client, enabled, generation, missingClientMessage, setLiveStatus]);

  const present = useCallback(async () => {
    if (!enabledRef.current) {
      throw new FailedError(disabledMessage);
    }
    const currentClient = clientRef.current;
    const configuration = configRef.current;
    if (
      currentClient == null ||
      configuration == null ||
      statusRef.current !== 'ready'
    ) {
      throw new FailedError(notReadyMessage);
    }
    const startedToken = loadToken.current;
    const unchanged = () =>
      enabledRef.current &&
      clientRef.current === currentClient &&
      loadToken.current === startedToken;
    setLiveStatus('presenting');
    try {
      const result = await presentSheet(currentClient, configuration);
      if (unchanged()) {
        configRef.current = null;
        setLiveStatus('idle');
      }
      return result;
    } catch (caught) {
      if (unchanged()) {
        setLiveStatus('ready');
      }
      throw caught;
    }
  }, [disabledMessage, notReadyMessage, presentSheet, setLiveStatus]);

  const reload = useCallback(() => {
    if (!enabledRef.current) {
      return Promise.reject(new FailedError(disabledMessage));
    }
    return new Promise<void>((resolve) => {
      reloadWaiters.current.push(resolve);
      setGeneration((value) => value + 1);
    });
  }, [disabledMessage]);

  return {
    status: enabled ? status : 'idle',
    error: enabled && status === 'error' ? error : null,
    reload,
    present,
  };
}
