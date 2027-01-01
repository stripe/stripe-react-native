import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FailedError,
  useStripeClient,
  type StripeClient,
} from '@stripe/react-native-core';
import { useNativeController } from './internal/useNativeController';
import {
  createCustomerSheet,
  type CreateCustomerSheetOptions,
  type CustomerSheetController,
  type CustomerSheetResult,
  type PresentCustomerSheetOptions,
} from './customerSheet';

const DISABLED = 'Customer Sheet is disabled.';
const NOT_READY = 'Customer Sheet is not ready.';
const REPLACED =
  'This Customer Sheet controller was replaced before initialization finished.';
const MISSING_CLIENT =
  'useCustomerSheet requires a StripeClient. Pass { client } or mount StripeClientProvider.';

/**
 * Status of `useCustomerSheet`. `idle` means `enabled` is false.
 */
export type CustomerSheetHookStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'presenting'
  | 'error';

/**
 * Options for `useCustomerSheet`.
 */
export type UseCustomerSheetOptions = {
  getConfiguration: () => Promise<CreateCustomerSheetOptions>;
  /** Defaults to the client from `StripeClientProvider`. */
  client?: StripeClient;
  enabled?: boolean;
};

/**
 * Result of `useCustomerSheet`. The hook creates the controller on mount when
 * `enabled` is true, and destroys it on unmount and on `reload()`.
 */
export type UseCustomerSheetResult = {
  status: CustomerSheetHookStatus;
  error: Error | null;
  reload: () => Promise<void>;
  present: (
    options?: PresentCustomerSheetOptions
  ) => Promise<CustomerSheetResult>;
  retrievePaymentOptionSelection: () => Promise<CustomerSheetResult>;
};

function notReady(): { status: 'failed'; error: FailedError } {
  return { status: 'failed', error: new FailedError(NOT_READY) };
}

/**
 * Creates a Customer Sheet from `getConfiguration` and keeps it until unmount,
 * disable, or `reload()`. The controller runs on the client passed in, or on
 * the provider's client. Creating the controller does not install that client.
 * On iOS the sheet uses that client's `STPAPIClient`. iOS still looks up card
 * numbers with the installed client. US bank account linking needs that
 * client to be the installed one. On Android, install that client first and keep it
 * installed while you use the sheet; a client that differs from the installed
 * one fails with `stripeErrorCode: 'client_mismatch'`. On Android, if that
 * happens after the provider's client changes, call `reload()`.
 * `enabled: false` leaves `status` at `idle`, and `reload` rejects.
 * `getConfiguration` runs on mount when `enabled` is true, on `reload()`, when
 * `client` changes, and when `enabled` becomes true.
 */
export function useCustomerSheet(
  options: UseCustomerSheetOptions
): UseCustomerSheetResult {
  const contextClient = useStripeClient();
  const client = options.client ?? contextClient;
  const enabled = options.enabled !== false;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const getConfigurationRef = useRef(options.getConfiguration);
  getConfigurationRef.current = options.getConfiguration;
  const missingClientError = useRef(new FailedError(MISSING_CLIENT)).current;
  const mountedRef = useRef(true);
  const loadRef = useRef(0);
  const [presenting, setPresenting] = useState(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const native = useNativeController(async () => {
    const load = ++loadRef.current;
    if (!enabledRef.current) {
      throw new FailedError(DISABLED);
    }
    if (client == null) {
      throw missingClientError;
    }
    const configuration = await getConfigurationRef.current();
    if (
      !mountedRef.current ||
      !enabledRef.current ||
      loadRef.current !== load
    ) {
      throw new FailedError(REPLACED);
    }
    return createCustomerSheet(client, configuration);
  }, [client, enabled]);
  const recreate = native.reload;

  const controllerRef = useRef<CustomerSheetController | null>(null);
  const ready = enabled && client != null && native.status === 'ready';
  controllerRef.current = ready ? native.controller : null;

  useEffect(() => {
    if (!ready) {
      setPresenting(false);
    }
  }, [ready]);

  const present = useCallback(
    async (
      presentOptions?: PresentCustomerSheetOptions
    ): Promise<CustomerSheetResult> => {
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

  const retrievePaymentOptionSelection =
    useCallback(async (): Promise<CustomerSheetResult> => {
      const current = controllerRef.current;
      if (current == null) {
        return notReady();
      }
      return current.retrievePaymentOptionSelection();
    }, []);

  const reload = useCallback(async () => {
    if (!enabledRef.current) {
      throw new FailedError(DISABLED);
    }
    await recreate();
  }, [recreate]);

  if (!enabled) {
    return {
      status: 'idle',
      error: null,
      reload,
      present,
      retrievePaymentOptionSelection,
    };
  }

  if (client == null) {
    return {
      status: 'error',
      error: missingClientError,
      reload,
      present,
      retrievePaymentOptionSelection,
    };
  }

  let status: CustomerSheetHookStatus = 'loading';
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
    status,
    error: status === 'error' ? error : null,
    reload,
    present,
    retrievePaymentOptionSelection,
  };
}
