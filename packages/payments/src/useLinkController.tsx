import { useCallback, useEffect, useRef } from 'react';
import {
  FailedError,
  useStripeClient,
  type StripeClient,
} from '@stripe/react-native-core';
import { useNativeController } from './internal/useNativeController';
import {
  createLinkController,
  type LinkConfirmResult,
  type LinkController,
  type LinkControllerConfiguration,
  type LinkPresentResult,
} from './linkController';

const NOT_READY = 'Link is not ready.';
const REPLACED =
  'This Link controller was replaced before initialization finished.';
const MISSING_CLIENT =
  'useLinkController requires a StripeClient. Pass { client } or mount StripeClientProvider.';

/**
 * Preview. Status of `useLinkController`.
 *
 * @beta
 */
export type LinkControllerHookStatus = 'idle' | 'loading' | 'ready' | 'error';

/**
 * Preview. Options for `useLinkController`.
 *
 * @beta
 */
export type UseLinkControllerOptions = {
  getConfiguration: () => Promise<LinkControllerConfiguration>;
  /**
   * Client used to create and present Link. Defaults to the client from
   * `StripeClientProvider`. `confirmSetupIntent` needs this client to be the
   * installed one.
   */
  client?: StripeClient;
};

/**
 * Preview. Result of `useLinkController`. The hook creates the controller on
 * mount and destroys it on unmount. `present` and `confirmSetupIntent` resolve
 * `{ status: 'failed' }` while the controller is not ready, or after it was
 * destroyed or replaced by another `createLinkController` call.
 *
 * @beta
 */
export type UseLinkControllerResult = {
  status: LinkControllerHookStatus;
  error: Error | null;
  present: () => Promise<LinkPresentResult>;
  confirmSetupIntent: (clientSecret: string) => Promise<LinkConfirmResult>;
};

function notReady(): { status: 'failed'; error: FailedError } {
  return { status: 'failed', error: new FailedError(NOT_READY) };
}

/**
 * Preview. Creates a Link controller from `getConfiguration` and keeps it until
 * unmount or a client change. Create and present run on the client passed in,
 * or the client from `StripeClientProvider`. Creating the controller does not
 * install that client. `confirmSetupIntent` needs that client to be the
 * installed one, because the native SDKs confirm with the installed client.
 * Use this hook or the root Link Controller API, not both. This API is in
 * preview and may change without notice. It has no effect unless the Stripe
 * account is enrolled in the preview.
 *
 * @beta
 */
export function useLinkController(
  options: UseLinkControllerOptions
): UseLinkControllerResult {
  const contextClient = useStripeClient();
  const client = options.client ?? contextClient;
  const getConfigurationRef = useRef(options.getConfiguration);
  getConfigurationRef.current = options.getConfiguration;
  const missingClientError = useRef(new FailedError(MISSING_CLIENT)).current;
  const mountedRef = useRef(true);
  const loadRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const native = useNativeController(async () => {
    const load = ++loadRef.current;
    if (client == null) {
      throw missingClientError;
    }
    const started = client;
    const configuration = await getConfigurationRef.current();
    if (!mountedRef.current || loadRef.current !== load) {
      throw new FailedError(REPLACED);
    }
    return createLinkController(started, configuration);
  }, [client]);

  const controllerRef = useRef<LinkController | null>(null);
  const ready = client != null && native.status === 'ready';
  controllerRef.current = ready ? native.controller : null;

  const present = useCallback(async (): Promise<LinkPresentResult> => {
    const current = controllerRef.current;
    if (current == null) {
      return notReady();
    }
    return current.present();
  }, []);

  const confirmSetupIntent = useCallback(
    async (clientSecret: string): Promise<LinkConfirmResult> => {
      const current = controllerRef.current;
      if (current == null) {
        return notReady();
      }
      return current.confirmSetupIntent(clientSecret);
    },
    []
  );

  if (client == null) {
    return {
      status: 'error',
      error: missingClientError,
      present,
      confirmSetupIntent,
    };
  }

  let status: LinkControllerHookStatus = 'loading';
  let error: Error | null = null;
  if (native.status === 'ready' && native.controller != null) {
    status = 'ready';
  } else if (native.status === 'error') {
    status = 'error';
    error = native.error;
  }

  return {
    status,
    error: status === 'error' ? error : null,
    present,
    confirmSetupIntent,
  };
}
