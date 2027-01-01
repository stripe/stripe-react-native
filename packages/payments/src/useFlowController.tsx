import { useCallback, useEffect, useRef, useState } from 'react';
import { FailedError, useStripeClient } from '@stripe/react-native-core';
import { useNativeController } from './internal/useNativeController';
import {
  createFlowController,
  type FlowController,
  type IntentConfiguration,
  type PaymentOption,
  type PaymentSheetResult,
  type PresentPaymentSheetOptions,
  type UpdateResult,
} from './paymentSheet';
import type { UsePaymentSheetOptions } from './usePaymentSheet';

const DISABLED = 'Flow Controller is disabled.';
const NOT_READY = 'Flow Controller is not ready.';
const REPLACED =
  'This Flow Controller was replaced before initialization finished.';
const MISSING_CLIENT =
  'useFlowController requires a StripeClient. Pass { client } or mount StripeClientProvider.';

/**
 * Status of `useFlowController`. `idle` means nothing is loaded, because
 * `enabled` is false or the payment completed. `selected` means a payment
 * option is chosen and `confirm` can run. `confirming` means that
 * confirmation is in progress.
 */
export type FlowControllerHookStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'presenting'
  | 'selected'
  | 'confirming'
  | 'error';

/**
 * Result of `useFlowController`. The hook creates the controller on mount when
 * `enabled` is true, and destroys it on unmount and on `reload()`. After a
 * completed payment, call `reload` before presenting again.
 */
export type UseFlowControllerResult = {
  status: FlowControllerHookStatus;
  error: Error | null;
  reload: () => Promise<void>;
  present: (
    options?: PresentPaymentSheetOptions
  ) => Promise<PaymentSheetResult>;
  update: (patch: Partial<IntentConfiguration>) => Promise<UpdateResult>;
  confirm: () => Promise<PaymentSheetResult>;
  paymentOption: PaymentOption | null;
};

function notReady(): { status: 'failed'; error: FailedError } {
  return { status: 'failed', error: new FailedError(NOT_READY) };
}

function hookStatus(
  controller: FlowController | null,
  presenting: boolean,
  confirming: boolean
): FlowControllerHookStatus {
  if (confirming) {
    return 'confirming';
  }
  if (presenting) {
    return 'presenting';
  }
  if (controller?.paymentOption) {
    return 'selected';
  }
  return 'ready';
}

/**
 * Creates a Flow Controller from `getConfiguration` and keeps it until
 * unmount, disable, or `reload()`. The sheet runs on the client passed in, or
 * on the client from `StripeClientProvider`. Creating the controller does not
 * install that client. `enabled: false` leaves `status` at `idle`, and
 * `reload` rejects. Closing the payment options without choosing resolves
 * `canceled` and keeps the earlier choice. A failed or canceled `confirm`,
 * and a `present` that fails or is dismissed, go back to `selected` when
 * native still has the option. After a completed payment, `status` is `idle`:
 * call `reload` before the next payment. If a newer sheet replaced this one,
 * `status` is `error`. On iOS, after `update` fails, call `update` again
 * before `present` or `confirm`.
 */
export function useFlowController(
  options: UsePaymentSheetOptions
): UseFlowControllerResult {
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
  const [confirming, setConfirming] = useState(false);
  const confirmingController = useRef<FlowController | null>(null);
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
    return createFlowController(client, configuration);
  }, [client, enabled]);
  const recreate = native.reload;

  useEffect(() => {
    if (native.status !== 'ready') {
      completedRef.current = false;
    }
  }, [native.status]);

  const controllerRef = useRef<FlowController | null>(null);
  const ready = enabled && client != null && native.status === 'ready';
  controllerRef.current = ready ? native.controller : null;

  useEffect(() => {
    if (!ready) {
      setPresenting(false);
      setConfirming(false);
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
        return await current.present(presentOptions);
      } finally {
        setPresenting(controllerRef.current?.status === 'presenting');
        setTick((value) => value + 1);
      }
    },
    []
  );

  const confirm = useCallback(async (): Promise<PaymentSheetResult> => {
    const current = controllerRef.current;
    if (current == null) {
      return notReady();
    }
    if (confirmingController.current === current) {
      return {
        status: 'failed',
        error: new FailedError(
          'A payment confirmation is already in progress.'
        ),
      };
    }
    confirmingController.current = current;
    setConfirming(true);
    try {
      const result = await current.confirm();
      if (result.status === 'completed') {
        completedRef.current = true;
      }
      return result;
    } finally {
      if (confirmingController.current === current) {
        confirmingController.current = null;
        setConfirming(false);
      }
      setTick((value) => value + 1);
    }
  }, []);

  const update = useCallback(
    async (patch: Partial<IntentConfiguration>): Promise<UpdateResult> => {
      const current = controllerRef.current;
      if (current == null) {
        return 'failed';
      }
      try {
        const result = await current.update(patch);
        setTick((value) => value + 1);
        return result;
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

  const paymentOption =
    enabled && native.controller != null
      ? native.controller.paymentOption
      : null;

  if (!enabled) {
    return {
      status: 'idle',
      error: null,
      reload,
      present,
      update,
      confirm,
      paymentOption: null,
    };
  }

  if (client == null) {
    return {
      status: 'error',
      error: missingClientError,
      reload,
      present,
      update,
      confirm,
      paymentOption: null,
    };
  }

  let status: FlowControllerHookStatus = 'loading';
  let error: Error | null = null;
  if (
    native.status === 'ready' &&
    native.controller != null &&
    native.controller.status !== 'destroyed'
  ) {
    status = hookStatus(native.controller, presenting, confirming);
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
    confirm,
    paymentOption,
  };
}
