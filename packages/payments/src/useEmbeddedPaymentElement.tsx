import { useCallback, useEffect, useRef, useState } from 'react';
import { FailedError, useStripeClient } from '@stripe/react-native-core';
import {
  createEmbeddedPaymentElement,
  embeddedPaymentElementViewProps,
  subscribeEmbeddedLoadFailure,
} from './embeddedPaymentElement';
import type { IntentConfiguration } from './types/paymentSheet';
import type {
  EmbeddedPaymentElementController,
  EmbeddedPaymentElementHookStatus,
  PaymentOptionDisplayData,
  UseEmbeddedPaymentElementOptions,
  UseEmbeddedPaymentElementResult,
} from './types/embeddedPaymentElement';

const DISABLED = 'Embedded Payment Element is disabled.';
const NOT_READY = 'Embedded Payment Element is not ready.';

export function useEmbeddedPaymentElement(
  options: UseEmbeddedPaymentElementOptions
): UseEmbeddedPaymentElementResult {
  const contextClient = useStripeClient();
  const client = options.client ?? contextClient;
  const enabled = options.enabled !== false;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const getConfigurationRef = useRef(options.getConfiguration);
  getConfigurationRef.current = options.getConfiguration;
  const handleRef = useRef<EmbeddedPaymentElementController | null>(null);
  const loadSurfaceRef = useRef<string | null>(null);
  const loadToken = useRef(0);
  const reloadWaiters = useRef<Array<() => void>>([]);
  const [generation, setGeneration] = useState(0);
  const requestKeyRef = useRef({ client, enabled, generation });
  requestKeyRef.current = { client, enabled, generation };
  const [committed, setCommitted] = useState(() => ({
    client,
    enabled,
    generation,
    status: (enabled ? 'loading' : 'idle') as EmbeddedPaymentElementHookStatus,
  }));
  const keyMatches =
    committed.client === client &&
    committed.enabled === enabled &&
    committed.generation === generation;
  const status: EmbeddedPaymentElementHookStatus = !enabled
    ? 'idle'
    : keyMatches
      ? committed.status
      : 'loading';
  const statusRef = useRef(status);
  statusRef.current = status;
  const [error, setError] = useState<Error | null>(null);
  const [paymentOption, setPaymentOption] = useState<
    PaymentOptionDisplayData | undefined
  >(undefined);
  const [controller, setController] =
    useState<EmbeddedPaymentElementController | null>(null);

  const setLiveStatus = useCallback(
    (next: EmbeddedPaymentElementHookStatus) => {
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
    },
    []
  );
  const stillCurrent = useCallback(
    (
      current: EmbeddedPaymentElementController,
      started: typeof requestKeyRef.current
    ) =>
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
    return subscribeEmbeddedLoadFailure(
      () => loadSurfaceRef.current,
      (failure) => {
        if (!enabledRef.current) {
          return;
        }
        const current = handleRef.current;
        handleRef.current = null;
        setController(null);
        setError(failure);
        setLiveStatus('error');
        if (current) {
          void current.destroy();
        }
      }
    );
  }, [setLiveStatus]);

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
    setPaymentOption(undefined);
    void (async () => {
      try {
        if (client == null) {
          throw new FailedError(
            'useEmbeddedPaymentElement requires a StripeClient. Pass { client } or mount StripeClientProvider.'
          );
        }
        const configuration = await getConfigurationRef.current();
        if (!alive || loadToken.current !== token) {
          return;
        }
        const onPaymentOptionChange = configuration.onPaymentOptionChange;
        const created = await createEmbeddedPaymentElement(client, {
          ...configuration,
          onPaymentOptionChange: (option) => {
            setPaymentOption(option ?? undefined);
            onPaymentOptionChange?.(option);
          },
        });
        if (!alive || loadToken.current !== token) {
          await created.destroy();
          return;
        }
        handleRef.current = created;
        loadSurfaceRef.current = embeddedPaymentElementViewProps(created)
          ?.configuration.confirmSurfaceId as string;
        setController(created);
        setPaymentOption(created.paymentOption);
        setError(null);
        setLiveStatus('ready');
      } catch (caught) {
        if (!alive || loadToken.current !== token) {
          return;
        }
        handleRef.current = null;
        setController(null);
        setPaymentOption(undefined);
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
      loadSurfaceRef.current = null;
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

  const requireReady = useCallback((): EmbeddedPaymentElementController => {
    rejectIfDisabled();
    const current = handleRef.current;
    if (current == null || statusRef.current !== 'ready') {
      throw new FailedError(NOT_READY);
    }
    return current;
  }, [rejectIfDisabled]);

  const confirm = useCallback(async () => {
    const current = requireReady();
    const started = requestKeyRef.current;
    setLiveStatus('confirming');
    try {
      const result = await current.confirm();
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
  }, [requireReady, setLiveStatus, stillCurrent]);

  const update = useCallback(
    async (patch?: Partial<IntentConfiguration>) => {
      const current = requireReady();
      return current.update(patch);
    },
    [requireReady]
  );

  const clear = useCallback(async () => {
    const current = requireReady();
    await current.clear();
    setPaymentOption(undefined);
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
  const effectiveStatus = status;
  const effectiveError = aligned && status === 'error' ? error : null;
  const effectivePaymentOption = aligned ? paymentOption : undefined;
  const effectiveController =
    aligned && controller?.status !== 'destroyed' ? controller : null;

  return {
    status: effectiveStatus,
    paymentOption: effectivePaymentOption,
    error: effectiveError,
    confirm,
    update,
    clear,
    reload,
    controller: effectiveController,
  };
}
