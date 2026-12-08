import { useCallback, useEffect, useRef, useState } from 'react';
import { FailedError, useStripeClient } from '@stripe/react-native-core';
import { createLinkController } from './createLinkController';
import type {
  LinkConfirmResult,
  LinkController,
  LinkControllerHookStatus,
  LinkPresentResult,
  UseLinkControllerOptions,
  UseLinkControllerResult,
} from './types';

const NOT_READY = 'Link is not ready.';
const MISSING_CLIENT =
  'useLinkController requires a StripeClient. Pass { client } or mount StripeClientProvider.';

/** Preview. May be removed. */
export function useLinkController(
  options: UseLinkControllerOptions
): UseLinkControllerResult {
  const contextClient = useStripeClient();
  const client = options.client ?? contextClient;
  const getConfigurationRef = useRef(options.getConfiguration);
  getConfigurationRef.current = options.getConfiguration;
  const handleRef = useRef<LinkController | null>(null);
  const requestKeyRef = useRef(client);
  requestKeyRef.current = client;
  const [committed, setCommitted] = useState(() => ({
    client,
    status: 'idle' as LinkControllerHookStatus,
  }));
  const keyMatches = committed.client === client;
  const status: LinkControllerHookStatus = keyMatches
    ? committed.status
    : 'loading';
  const statusRef = useRef(status);
  statusRef.current = status;
  const [error, setError] = useState<Error | null>(null);

  const setStatus = useCallback((next: LinkControllerHookStatus) => {
    statusRef.current = next;
    setCommitted({ client: requestKeyRef.current, status: next });
  }, []);

  useEffect(() => {
    if (client == null) {
      handleRef.current = null;
      setError(new FailedError(MISSING_CLIENT));
      setStatus('error');
      return;
    }
    let alive = true;
    setError(null);
    setStatus('loading');
    void (async () => {
      try {
        const configuration = await getConfigurationRef.current();
        if (!alive) {
          return;
        }
        const created = await createLinkController(client, configuration);
        if (!alive) {
          await created.destroy();
          return;
        }
        handleRef.current = created;
        setError(null);
        setStatus('ready');
      } catch (caught) {
        if (!alive) {
          return;
        }
        handleRef.current = null;
        setError(
          caught instanceof Error
            ? caught
            : new FailedError('The operation failed')
        );
        setStatus('error');
      }
    })();
    return () => {
      alive = false;
      const current = handleRef.current;
      handleRef.current = null;
      if (current) {
        void current.destroy();
      }
    };
  }, [client, setStatus]);

  const requireReady = useCallback((): LinkController => {
    const current = handleRef.current;
    if (current == null || statusRef.current !== 'ready') {
      throw new FailedError(NOT_READY);
    }
    return current;
  }, []);

  const present = useCallback(async (): Promise<LinkPresentResult> => {
    return requireReady().present();
  }, [requireReady]);

  const confirmSetupIntent = useCallback(
    async (clientSecret: string): Promise<LinkConfirmResult> => {
      return requireReady().confirmSetupIntent(clientSecret);
    },
    [requireReady]
  );

  return {
    status,
    error: status === 'error' ? error : null,
    present,
    confirmSetupIntent,
  };
}
