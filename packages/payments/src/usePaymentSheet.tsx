import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FailedError,
  useStripeClient,
  type StripeClient,
} from '@stripe/react-native-core';
import { useNativeController } from './internal/useNativeController';
import {
  createPaymentSheet,
  type CreatePaymentSheetOptions,
  type IntentConfiguration,
  type PaymentSheetController,
  type PaymentSheetResult,
  type PresentPaymentSheetOptions,
  type UpdateResult,
} from './paymentSheet';

const DISABLED = 'Payment Sheet is disabled.';
const NOT_READY = 'Payment Sheet is not ready.';
const REPLACED =
  'This Payment Sheet controller was replaced before initialization finished.';
const MISSING_CLIENT =
  'usePaymentSheet requires a StripeClient. Pass { client } or mount StripeClientProvider.';

/**
 * Status of `usePaymentSheet`. `idle` means nothing is loaded, because
 * `enabled` is false or the payment completed.
 */
export type PaymentSheetHookStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'presenting'
  | 'error';

/**
 * Options for `usePaymentSheet` and `useFlowController`.
 */
export type UsePaymentSheetOptions = {
  getConfiguration: () => Promise<CreatePaymentSheetOptions>;
  /** Defaults to the client from `StripeClientProvider`. */
  client?: StripeClient;
  enabled?: boolean;
};

/**
 * Result of `usePaymentSheet`. The hook creates the controller on mount when
 * `enabled` is true, and destroys it on unmount and on `reload()`. After a
 * completed payment, call `reload` before presenting again.
 */
export type UsePaymentSheetResult = {
  status: PaymentSheetHookStatus;
  error: Error | null;
  reload: () => Promise<void>;
  present: (
    options?: PresentPaymentSheetOptions
  ) => Promise<PaymentSheetResult>;
  update: (patch: Partial<IntentConfiguration>) => Promise<UpdateResult>;
};

function notReady(): { status: 'failed'; error: FailedError } {
  return { status: 'failed', error: new FailedError(NOT_READY) };
}

/**
 * Creates a Payment Sheet from `getConfiguration` and keeps it until unmount,
 * disable, or `reload()`. The sheet runs on the client passed in, or on the
 * client from `StripeClientProvider`. Creating the controller does not install
 * that client. `enabled: false` leaves `status` at `idle`, and `reload`
 * rejects. `getConfiguration` runs on mount when `enabled` is true, on
 * `reload()`, when `client` changes, and when `enabled` becomes true. After a
 * completed payment, `status` is `idle`: call `reload` before the next
 * payment. If a newer sheet replaced this one, `status` is `error`.
 */
export function usePaymentSheet(
  options: UsePaymentSheetOptions
): UsePaymentSheetResult {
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
  const completedRef = useRef(false);
  const [, setTick] = useState(0);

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
    return createPaymentSheet(client, configuration);
  }, [client, enabled]);
  const recreate = native.reload;

  useEffect(() => {
    if (native.status !== 'ready') {
      completedRef.current = false;
    }
  }, [native.status]);

  const controllerRef = useRef<PaymentSheetController | null>(null);
  const ready = enabled && client != null && native.status === 'ready';
  controllerRef.current = ready ? native.controller : null;

  useEffect(() => {
    if (!ready) {
      setPresenting(false);
    }
  }, [ready]);

  const present = useCallback(
    async (
      presentOptions?: PresentPaymentSheetOptions
    ): Promise<PaymentSheetResult> => {
      const current = controllerRef.current;
      if (current == null) {
        return notReady();
      }
      setPresenting(true);
      try {
        const result = await current.present(presentOptions);
        if (result.status === 'completed') {
          completedRef.current = true;
        }
        return result;
      } finally {
        setPresenting(controllerRef.current?.status === 'presenting');
        setTick((value) => value + 1);
      }
    },
    []
  );

  const update = useCallback(
    async (patch: Partial<IntentConfiguration>): Promise<UpdateResult> => {
      const current = controllerRef.current;
      if (current == null) {
        return 'failed';
      }
      try {
        return await current.update(patch);
      } catch {
        return 'failed';
      }
    },
    []
  );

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
      update,
    };
  }

  if (client == null) {
    return {
      status: 'error',
      error: missingClientError,
      reload,
      present,
      update,
    };
  }

  let status: PaymentSheetHookStatus = 'loading';
  let error: Error | null = null;
  if (presenting && native.status === 'ready') {
    status = 'presenting';
  } else if (
    native.status === 'ready' &&
    native.controller != null &&
    native.controller.status !== 'destroyed'
  ) {
    status = 'ready';
  } else if (
    native.status === 'ready' &&
    native.controller?.status === 'destroyed'
  ) {
    if (completedRef.current) {
      status = 'idle';
    } else {
      status = 'error';
      error = new FailedError(
        'A newer Payment Sheet replaced this one. Call reload().'
      );
    }
  } else if (native.status === 'error') {
    status = 'error';
    error = native.error;
  }

  return {
    status,
    error: status === 'error' ? error : null,
    reload,
    present,
    update,
  };
}
