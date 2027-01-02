import { useCallback, useEffect, useRef, useState } from 'react';
import { FailedError, useStripeClient } from '@stripe/react-native-core';
import { useNativeController } from './internal/useNativeController';
import { createPlatformPay } from './platformPay';
import type {
  PlatformPayController,
  PlatformPayHookStatus,
  PlatformPayResult,
  PresentPlatformPayOptions,
  UsePlatformPayOptions,
  UsePlatformPayResult,
} from './types/platformPayApi';

const DISABLED = 'Platform Pay is disabled.';
const NOT_READY = 'Platform Pay is not ready.';
const MISSING_CLIENT =
  'usePlatformPay requires a StripeClient. Pass { client } or mount StripeClientProvider.';

function notReady(): PlatformPayResult {
  return { status: 'failed', error: new FailedError(NOT_READY) };
}

/**
 * Creates Platform Pay from `getConfiguration` and keeps it until unmount,
 * disable, or `reload()`. The controller runs on the client passed in, or on
 * the client from `StripeClientProvider`. Creating it does not install that
 * client. `enabled: false` leaves `status` at `idle`, and `reload` rejects.
 */
export function usePlatformPay(
  options: UsePlatformPayOptions
): UsePlatformPayResult {
  const contextClient = useStripeClient();
  const client = options.client ?? contextClient;
  const enabled = options.enabled !== false;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const getConfigurationRef = useRef(options.getConfiguration);
  getConfigurationRef.current = options.getConfiguration;
  const missingClientError = useRef(new FailedError(MISSING_CLIENT)).current;
  const [presenting, setPresenting] = useState(false);
  const [supported, setSupported] = useState<boolean | null>(null);

  const native = useNativeController(async () => {
    if (!enabledRef.current) {
      throw new FailedError(DISABLED);
    }
    if (client == null) {
      throw missingClientError;
    }
    const configuration = await getConfigurationRef.current();
    return createPlatformPay(client, configuration);
  }, [client, enabled]);
  const recreate = native.reload;

  const controllerRef = useRef<PlatformPayController | null>(null);
  const ready = enabled && client != null && native.status === 'ready';
  controllerRef.current = ready ? native.controller : null;

  useEffect(() => {
    if (!ready || native.controller == null) {
      setSupported(null);
      setPresenting(false);
      return;
    }
    let alive = true;
    native.controller
      .isSupported()
      .then((value) => {
        if (alive) {
          setSupported(value);
        }
      })
      .catch(() => {
        if (alive) {
          setSupported(false);
        }
      });
    return () => {
      alive = false;
    };
  }, [ready, native.controller]);

  const present = useCallback(
    async (
      presentOptions?: PresentPlatformPayOptions
    ): Promise<PlatformPayResult> => {
      const current = controllerRef.current;
      if (current == null) {
        return notReady();
      }
      setPresenting(true);
      try {
        return await current.present(presentOptions);
      } finally {
        setPresenting(controllerRef.current?.status === 'presenting');
      }
    },
    []
  );

  const dismiss = useCallback(async () => {
    const current = controllerRef.current;
    if (current == null) {
      throw new FailedError(NOT_READY);
    }
    await current.dismiss();
  }, []);

  const openSetup = useCallback(async () => {
    const current = controllerRef.current;
    if (current == null) {
      throw new FailedError(NOT_READY);
    }
    await current.openSetup();
  }, []);

  const reload = useCallback(async () => {
    if (!enabledRef.current) {
      throw new FailedError(DISABLED);
    }
    await recreate();
  }, [recreate]);

  if (!enabled) {
    return {
      supported: null,
      status: 'idle',
      error: null,
      reload,
      dismiss,
      openSetup,
      present,
      controller: null,
    };
  }

  if (client == null) {
    return {
      supported: null,
      status: 'error',
      error: missingClientError,
      reload,
      dismiss,
      openSetup,
      present,
      controller: null,
    };
  }

  let status: PlatformPayHookStatus = 'loading';
  let error: Error | null = null;
  if (presenting && native.status === 'ready') {
    status = 'presenting';
  } else if (native.status === 'ready' && native.controller != null) {
    status = 'ready';
  } else if (native.status === 'error') {
    status = 'error';
    error = native.error;
  }

  return {
    supported: status === 'ready' || status === 'presenting' ? supported : null,
    status,
    error: status === 'error' ? error : null,
    reload,
    dismiss,
    openSetup,
    present,
    controller:
      native.controller?.status !== 'destroyed' ? native.controller : null,
  };
}
