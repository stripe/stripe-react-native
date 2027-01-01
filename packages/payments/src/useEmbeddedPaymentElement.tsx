import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FailedError, useStripeClient } from '@stripe/react-native-core';
import { useNativeController } from './internal/useNativeController';
import {
  createEmbeddedPaymentElement,
  embeddedLoadError,
  embeddedNativeLoaded,
  embeddedPaymentElementBinding,
  type EmbeddedPaymentElementController,
  type EmbeddedPaymentElementResult,
  type IntentConfiguration,
  type PaymentOptionDisplayData,
  type UpdateResult,
} from './embeddedPaymentElement';
import type {
  EmbeddedPaymentElementHookStatus,
  UseEmbeddedPaymentElementOptions,
} from './types/embeddedPaymentElement';

export type {
  EmbeddedPaymentElementHookStatus,
  UseEmbeddedPaymentElementOptions,
} from './types/embeddedPaymentElement';

const DISABLED = 'Embedded Payment Element is disabled.';
const MISSING_CLIENT =
  'useEmbeddedPaymentElement requires a StripeClient. Pass { client } or mount StripeClientProvider.';
const NOT_READY = 'Embedded Payment Element is not ready.';

export type UseEmbeddedPaymentElementResult = {
  status: EmbeddedPaymentElementHookStatus;
  paymentOption: PaymentOptionDisplayData | null;
  error: Error | null;
  confirm: () => Promise<EmbeddedPaymentElementResult>;
  update: (patch?: Partial<IntentConfiguration>) => Promise<UpdateResult>;
  clear: () => Promise<void>;
  reload: () => Promise<void>;
  controller: EmbeddedPaymentElementController | null;
};

/**
 * Loads an Embedded Payment Element for `EmbeddedPaymentElementView`. The
 * hook owns the native lifecycle and destroys the controller on unmount and
 * on `reload()`. It does not reload by itself when another element takes
 * this one's place: call `reload()`. On Android the element loads when the
 * view mounts, so mount the view while `status` is `loading`.
 */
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
  const [, setTick] = useState(0);

  const native = useNativeController(async () => {
    if (!enabledRef.current) {
      throw new FailedError(DISABLED);
    }
    if (client == null) {
      throw new FailedError(MISSING_CLIENT);
    }
    const configuration = await getConfigurationRef.current();
    return createEmbeddedPaymentElement(client, configuration);
  }, [client, enabled]);

  useEffect(() => {
    const controller = native.controller;
    const binding = embeddedPaymentElementBinding(controller);
    if (binding == null) {
      return;
    }
    return binding.subscribe(() => {
      setTick((value) => value + 1);
    });
  }, [native.controller]);

  const confirm = useCallback(async () => {
    const controller = native.controller;
    if (controller == null) {
      return {
        status: 'failed' as const,
        error: new FailedError(NOT_READY),
      };
    }
    return controller.confirm();
  }, [native.controller]);

  const update = useCallback(
    async (patch?: Partial<IntentConfiguration>) => {
      const controller = native.controller;
      if (controller == null) {
        return 'failed' as const;
      }
      return controller.update(patch);
    },
    [native.controller]
  );

  const clear = useCallback(async () => {
    const controller = native.controller;
    if (controller == null) {
      throw new FailedError(NOT_READY);
    }
    await controller.clear();
  }, [native.controller]);

  const nativeReload = native.reload;
  const reload = useCallback(async () => {
    if (!enabledRef.current) {
      throw new FailedError(DISABLED);
    }
    await nativeReload();
  }, [nativeReload]);

  const loadError = embeddedLoadError(native.controller);
  const loaded = embeddedNativeLoaded(native.controller);
  const controller = enabled ? native.controller : null;
  const paymentOption = controller?.paymentOption ?? null;
  const error = enabled ? (native.error ?? loadError ?? null) : null;

  let status: EmbeddedPaymentElementHookStatus = 'idle';
  if (enabled) {
    status = 'loading';
    if (error) {
      status = 'error';
    } else if (native.controller?.status === 'confirming') {
      status = 'confirming';
    } else if (native.controller != null && loaded) {
      status = 'ready';
    } else if (native.status === 'error') {
      status = 'error';
    }
  }

  return useMemo(
    () => ({
      status,
      paymentOption,
      error: status === 'error' ? error : null,
      confirm,
      update,
      clear,
      reload,
      controller,
    }),
    [status, controller, paymentOption, error, confirm, update, clear, reload]
  );
}
