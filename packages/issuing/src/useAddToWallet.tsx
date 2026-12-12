import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FailedError,
  useStripeClient,
  type StripeClient,
} from '@stripe/react-native-core';
import { createAddToWallet, AddToWalletController } from './createAddToWallet';
import type {
  CanAddCardToWalletDetails,
  IssuedCardDetails,
  UseAddToWalletOptions,
  UseAddToWalletStatus,
} from './types';

const MISSING_CLIENT =
  'useAddToWallet requires a StripeClient. Pass { client } or mount StripeClientProvider.';

export type UseAddToWalletResult = {
  status: UseAddToWalletStatus;
  error: Error | null;
  details?: CanAddCardToWalletDetails;
  reload: () => Promise<void>;
  client?: StripeClient;
  ephemeralKey?: object;
  cardDetails?: IssuedCardDetails;
  testEnv?: boolean;
  isBounceProvisioned?: boolean;
};

/**
 * Create an add to wallet controller for the card that `getConfiguration` returns, on `options.client` or the nearest `StripeClientProvider` client.
 *
 * @returns The hook result. Pass it to `<AddToWalletButton />` when `status` is `'ready'`.
 */
export function useAddToWallet(
  options: UseAddToWalletOptions
): UseAddToWalletResult {
  const contextClient = useStripeClient();
  const client = options.client ?? contextClient;
  const enabled = options.enabled !== false;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const clientRef = useRef<StripeClient | null>(client);
  clientRef.current = client;
  const getConfigurationRef = useRef(options.getConfiguration);
  getConfigurationRef.current = options.getConfiguration;
  const controllerRef = useRef<AddToWalletController | null>(null);
  const loadToken = useRef(0);
  const [status, setStatus] = useState<UseAddToWalletStatus>(
    enabled ? 'loading' : 'idle'
  );
  const [error, setError] = useState<Error | null>(null);
  const [controller, setController] = useState<AddToWalletController | null>(
    null
  );

  const load = useCallback(async () => {
    const token = ++loadToken.current;
    const previous = controllerRef.current;
    controllerRef.current = null;
    setController(null);
    if (previous) {
      await previous.destroy();
      if (loadToken.current !== token) {
        return;
      }
    }
    if (!enabledRef.current) {
      setError(null);
      setStatus('idle');
      return;
    }
    setError(null);
    setStatus('loading');
    try {
      const current = clientRef.current;
      if (current == null) {
        throw new FailedError(MISSING_CLIENT);
      }
      const configuration = await getConfigurationRef.current();
      if (loadToken.current !== token) {
        return;
      }
      const created = await createAddToWallet(current, configuration);
      if (loadToken.current !== token) {
        await created.destroy();
        return;
      }
      controllerRef.current = created;
      setController(created);
      setError(null);
      setStatus(created.status === 'ineligible' ? 'ineligible' : 'ready');
    } catch (caught) {
      if (loadToken.current !== token) {
        return;
      }
      controllerRef.current = null;
      setController(null);
      setError(
        caught instanceof Error
          ? caught
          : new FailedError('The operation failed')
      );
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    void load();
    return () => {
      loadToken.current += 1;
      const current = controllerRef.current;
      controllerRef.current = null;
      if (current) {
        void current.destroy();
      }
    };
  }, [client, enabled, load]);

  const live =
    status === 'ready' || status === 'ineligible' ? controller : null;

  return {
    status,
    error: status === 'error' ? error : null,
    details: live?.details,
    reload: load,
    client: live?.client,
    ephemeralKey: live?.ephemeralKey,
    cardDetails: live?.cardDetails,
    testEnv: live?.testEnv,
    isBounceProvisioned: live?.isBounceProvisioned,
  };
}
