import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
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
  const missingClientError = useMemo(() => new FailedError(MISSING_CLIENT), []);
  // Changes in render when the client identity changes, so a previous
  // ready entry cannot match before this client's create finishes.
  const generation = useRef({ client, epoch: 0 });
  if (generation.current.client !== client) {
    generation.current = {
      client,
      epoch: generation.current.epoch + 1,
    };
  }
  const epoch = generation.current.epoch;
  const [created, setCreated] = useState<{
    client: NonNullable<typeof client>;
    epoch: number;
    status: 'ready' | 'error';
    error: Error | null;
  } | null>(null);
  let status: LinkControllerHookStatus = 'loading';
  let error: Error | null = null;
  if (client == null) {
    status = 'error';
    error = missingClientError;
  } else if (
    created != null &&
    created.client === client &&
    created.epoch === epoch
  ) {
    status = created.status;
    error = created.status === 'error' ? created.error : null;
  }

  const getConfigurationRef = useRef(options.getConfiguration);
  const handleRef = useRef<LinkController | null>(null);
  const statusRef = useRef(status);

  useLayoutEffect(() => {
    getConfigurationRef.current = options.getConfiguration;
    statusRef.current = status;
  }, [options.getConfiguration, status]);

  useEffect(() => {
    if (client == null) {
      handleRef.current = null;
      setCreated((previous) => (previous == null ? previous : null));
      return;
    }
    const currentClient = client;
    const currentEpoch = epoch;
    let alive = true;
    void (async () => {
      try {
        const configuration = await getConfigurationRef.current();
        if (!alive) {
          return;
        }
        const controller = await createLinkController(
          currentClient,
          configuration
        );
        if (!alive) {
          await controller.destroy();
          return;
        }
        handleRef.current = controller;
        setCreated({
          client: currentClient,
          epoch: currentEpoch,
          status: 'ready',
          error: null,
        });
      } catch (caught) {
        if (!alive) {
          return;
        }
        handleRef.current = null;
        setCreated({
          client: currentClient,
          epoch: currentEpoch,
          status: 'error',
          error:
            caught instanceof Error
              ? caught
              : new FailedError('The operation failed'),
        });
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
  }, [client, epoch]);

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
