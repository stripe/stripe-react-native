import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  FailedError,
  useStripeClient,
  type StripeClient,
} from '@stripe/react-native-core';
import { OnrampContext } from './context';
import { createOnramp } from './onramp';
import type { CreateOnrampOptions, OnrampSession } from './types';

const MISSING_CLIENT =
  'StripeOnrampProvider requires a StripeClient. Pass client or mount StripeClientProvider.';

/**
 * Preview. Creates an Onramp session and publishes it to child hooks.
 *
 * @beta
 */
export function StripeOnrampProvider({
  client: clientProp,
  getConfiguration,
  getAuthIntentId,
  children,
}: {
  client?: StripeClient;
  getConfiguration: () => Promise<CreateOnrampOptions> | CreateOnrampOptions;
  getAuthIntentId?: () => Promise<string>;
  children: React.ReactNode;
}): React.ReactElement {
  const contextClient = useStripeClient();
  const client = clientProp ?? contextClient;
  const getConfigurationRef = useRef(getConfiguration);
  getConfigurationRef.current = getConfiguration;
  const getAuthIntentIdRef = useRef(getAuthIntentId);
  getAuthIntentIdRef.current = getAuthIntentId;
  const [session, setSession] = useState<OnrampSession | null>(null);
  const [status, setStatus] = useState<
    'loading' | 'ready' | 'error' | 'destroyed'
  >('loading');
  const [error, setError] = useState<Error | null>(null);
  const loadToken = useRef(0);
  const sessionRef = useRef<OnrampSession | null>(null);
  const loadChain = useRef(Promise.resolve());

  const load = useCallback(async () => {
    const token = ++loadToken.current;
    const previous = loadChain.current;
    let release: () => void = () => undefined;
    loadChain.current = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      if (loadToken.current !== token) {
        return;
      }
      setStatus('loading');
      setError(null);
      setSession(null);
      if (client == null) {
        setStatus('error');
        setError(new FailedError(MISSING_CLIENT));
        return;
      }
      try {
        const configuration = await getConfigurationRef.current();
        const created = await createOnramp(client, {
          ...configuration,
          getAuthIntentId:
            getAuthIntentIdRef.current ?? configuration.getAuthIntentId,
        });
        if (loadToken.current !== token) {
          await created.destroy();
          return;
        }
        sessionRef.current = created;
        setSession(created);
        setStatus('ready');
      } catch (caught) {
        if (loadToken.current !== token) {
          return;
        }
        setSession(null);
        setError(
          caught instanceof Error ? caught : new FailedError(String(caught))
        );
        setStatus('error');
      }
    } finally {
      release();
    }
  }, [client]);

  useEffect(() => {
    load().catch(() => undefined);
    return () => {
      loadToken.current += 1;
      const current = sessionRef.current;
      sessionRef.current = null;
      current?.destroy().catch(() => undefined);
    };
  }, [load]);

  const destroy = useCallback(async () => {
    loadToken.current += 1;
    const current = sessionRef.current;
    sessionRef.current = null;
    setSession(null);
    setStatus('destroyed');
    if (current) {
      await current.destroy();
    }
  }, []);

  return (
    <OnrampContext.Provider
      value={{
        session,
        status,
        error,
        reload: load,
        destroy,
      }}
    >
      {children}
    </OnrampContext.Provider>
  );
}
