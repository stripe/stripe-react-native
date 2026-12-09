import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FailedError, useStripeClient } from '@stripe/react-native-core';
import { createPlatformPay } from './platformPay';
import type {
  PlatformPayController,
  PlatformPayHookStatus,
  PresentPlatformPayOptions,
  UsePlatformPayOptions,
  UsePlatformPayResult,
} from './types/platformPayApi';

const DISABLED = 'Platform Pay is disabled.';
const NOT_READY = 'Platform Pay is not ready.';
const MISSING_CLIENT =
  'usePlatformPay requires a StripeClient. Pass { client } or mount StripeClientProvider.';

export function usePlatformPay(
  hookOptions: UsePlatformPayOptions
): UsePlatformPayResult {
  const contextClient = useStripeClient();
  const client = hookOptions.client ?? contextClient;
  const enabled = hookOptions.enabled !== false;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const getConfigurationRef = useRef(hookOptions.getConfiguration);
  getConfigurationRef.current = hookOptions.getConfiguration;
  const handleRef = useRef<PlatformPayController | null>(null);
  const loadToken = useRef(0);
  const reloadWaiters = useRef<Array<() => void>>([]);
  const [generation, setGeneration] = useState(0);
  const requestKeyRef = useRef({ client, enabled, generation });
  requestKeyRef.current = { client, enabled, generation };
  const [committed, setCommitted] = useState(() => ({
    client,
    enabled,
    generation,
    status: (enabled ? 'loading' : 'idle') as PlatformPayHookStatus,
  }));
  const keyMatches =
    committed.client === client &&
    committed.enabled === enabled &&
    committed.generation === generation;
  const status: PlatformPayHookStatus = !enabled
    ? 'idle'
    : keyMatches
      ? committed.status
      : 'loading';
  const statusRef = useRef(status);
  statusRef.current = status;
  const [error, setError] = useState<Error | null>(null);
  const [supported, setSupported] = useState<boolean | null>(null);
  const [controller, setController] = useState<PlatformPayController | null>(
    null
  );

  const setLiveStatus = useCallback((next: PlatformPayHookStatus) => {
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
    (current: PlatformPayController, started: typeof requestKeyRef.current) =>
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
    setSupported(null);
    void (async () => {
      let created: PlatformPayController | null = null;
      try {
        if (client == null) {
          throw new FailedError(MISSING_CLIENT);
        }
        const configuration = await getConfigurationRef.current();
        created = await createPlatformPay(client, configuration);
        if (!alive) {
          await created.destroy();
          return;
        }
        const deviceSupported = await created.isSupported();
        if (!alive) {
          await created.destroy();
          return;
        }
        handleRef.current = created;
        setController(created);
        setSupported(deviceSupported);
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
        setSupported(null);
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

  const requireController = useCallback(
    (duringPresent: boolean): PlatformPayController => {
      rejectIfDisabled();
      const current = handleRef.current;
      const state = statusRef.current;
      const usable =
        state === 'ready' || (duringPresent && state === 'presenting');
      if (current == null || !usable) {
        throw new FailedError(NOT_READY);
      }
      return current;
    },
    [rejectIfDisabled]
  );

  const present = useCallback(
    async (presentOptions?: PresentPlatformPayOptions) => {
      const current = requireController(false);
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
    [requireController, setLiveStatus, stillCurrent]
  );

  const update = useCallback(
    async (patch: Parameters<PlatformPayController['update']>[0]) => {
      const current = requireController(true);
      await current.update(patch);
    },
    [requireController]
  );

  const dismiss = useCallback(async () => {
    const current = requireController(true);
    await current.dismiss();
  }, [requireController]);

  const openSetup = useCallback(async () => {
    const current = requireController(false);
    await current.openSetup();
  }, [requireController]);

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
  const visibleSupported =
    aligned && (status === 'ready' || status === 'presenting')
      ? supported
      : null;
  const visibleController =
    aligned && controller?.status !== 'destroyed' ? controller : null;

  return useMemo(
    () => ({
      supported: visibleSupported,
      status,
      error: aligned && status === 'error' ? error : null,
      reload,
      dismiss,
      openSetup,
      present,
      update,
      controller: visibleController,
    }),
    [
      aligned,
      dismiss,
      error,
      openSetup,
      present,
      reload,
      status,
      update,
      visibleController,
      visibleSupported,
    ]
  );
}
