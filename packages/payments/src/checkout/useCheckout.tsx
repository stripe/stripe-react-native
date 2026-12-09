import { useCallback, useEffect, useRef, useState } from 'react';
import { FailedError, useStripeClient } from '@stripe/react-native-core';
import { createCheckoutController } from './createCheckout';
import type {
  CheckoutController,
  CheckoutControllerStatus,
  CheckoutCurrencySelectorElement,
  CheckoutHookStatus,
  CheckoutPaymentElement,
  CheckoutResult,
  CheckoutSession,
  UseCheckoutOptions,
  UseCheckoutResult,
} from './types';

const DISABLED = 'Checkout is disabled.';
const NOT_READY = 'Checkout is not ready.';
const MISSING_CLIENT =
  'useCheckout requires a StripeClient. Pass { client } or mount StripeClientProvider.';

function hookStatus(status: CheckoutControllerStatus): CheckoutHookStatus {
  if (status === 'destroyed') {
    return 'error';
  }
  return status;
}

/** Preview. May be removed. */
export function useCheckout(options: UseCheckoutOptions): UseCheckoutResult {
  const contextClient = useStripeClient();
  const client = options.client ?? contextClient;
  const enabled = options.enabled !== false;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const getConfigurationRef = useRef(options.getConfiguration);
  getConfigurationRef.current = options.getConfiguration;
  const handleRef = useRef<CheckoutController | null>(null);
  const confirmingRef = useRef(false);
  const loadToken = useRef(0);
  const reloadWaiters = useRef<Array<() => void>>([]);
  const [generation, setGeneration] = useState(0);
  const requestKeyRef = useRef({ client, enabled, generation });
  requestKeyRef.current = { client, enabled, generation };
  const [committed, setCommitted] = useState(() => ({
    client,
    enabled,
    generation,
    status: (enabled ? 'loading' : 'idle') as CheckoutHookStatus,
  }));
  const keyMatches =
    committed.client === client &&
    committed.enabled === enabled &&
    committed.generation === generation;
  const status: CheckoutHookStatus = !enabled
    ? 'idle'
    : keyMatches
      ? committed.status
      : 'loading';
  const statusRef = useRef(status);
  statusRef.current = status;
  const [error, setError] = useState<Error | null>(null);
  const [session, setSession] = useState<CheckoutSession | null>(null);
  const [paymentElement, setPaymentElement] =
    useState<CheckoutPaymentElement | null>(null);
  const [currencySelectorElement, setCurrencySelectorElement] =
    useState<CheckoutCurrencySelectorElement | null>(null);
  const [controller, setController] = useState<CheckoutController | null>(null);

  const setLiveStatus = useCallback((next: CheckoutHookStatus) => {
    statusRef.current = next;
    const key = requestKeyRef.current;
    setCommitted((previous) => {
      if (
        previous.client === key.client &&
        previous.enabled === key.enabled &&
        previous.generation === key.generation &&
        previous.status === next
      ) {
        return previous;
      }
      return {
        client: key.client,
        enabled: key.enabled,
        generation: key.generation,
        status: next,
      };
    });
  }, []);

  const settleReload = () => {
    const waiters = reloadWaiters.current;
    reloadWaiters.current = [];
    waiters.forEach((resolve) => resolve());
  };

  useEffect(() => {
    const token = ++loadToken.current;
    if (!enabled) {
      setLiveStatus('idle');
      settleReload();
      return;
    }
    let alive = true;
    setLiveStatus('loading');
    setError(null);
    setSession(null);
    setPaymentElement(null);
    setCurrencySelectorElement(null);
    setController(null);
    void (async () => {
      let created: CheckoutController | null = null;
      try {
        if (client == null) {
          throw new FailedError(MISSING_CLIENT);
        }
        const configuration = await getConfigurationRef.current();
        if (!alive) {
          return;
        }
        created = await createCheckoutController(
          client,
          configuration,
          (updated) => {
            if (!alive || handleRef.current !== updated) {
              return;
            }
            setSession(updated.session);
            if (!confirmingRef.current) {
              setLiveStatus(hookStatus(updated.status));
            }
          }
        );
        if (!alive) {
          await created.destroy();
          return;
        }
        handleRef.current = created;
        setController(created);
        setPaymentElement(created.paymentElement);
        setCurrencySelectorElement(created.currencySelectorElement);
        setSession(created.session);
        setError(null);
        setLiveStatus(hookStatus(created.status));
      } catch (caught) {
        if (created != null) {
          await created.destroy();
        }
        if (!alive) {
          return;
        }
        handleRef.current = null;
        setController(null);
        setPaymentElement(null);
        setCurrencySelectorElement(null);
        setSession(null);
        setError(
          caught instanceof Error
            ? caught
            : new FailedError('The operation failed')
        );
        setLiveStatus('error');
      } finally {
        if (loadToken.current === token) {
          settleReload();
        }
      }
    })();
    return () => {
      alive = false;
      confirmingRef.current = false;
      const current = handleRef.current;
      handleRef.current = null;
      if (current) {
        void current.destroy();
      }
    };
  }, [client, enabled, generation, setLiveStatus]);

  const rejectIfDisabled = useCallback((): void => {
    if (!enabledRef.current) {
      throw new FailedError(DISABLED);
    }
  }, []);

  const requireReady = useCallback((): CheckoutController => {
    rejectIfDisabled();
    const current = handleRef.current;
    const live =
      statusRef.current === 'ready' ||
      statusRef.current === 'updating' ||
      statusRef.current === 'confirming';
    if (current == null || !live) {
      throw new FailedError(NOT_READY);
    }
    return current;
  }, [rejectIfDisabled]);

  const updateEmail = useCallback(
    (email: string | null) => requireReady().updateEmail(email),
    [requireReady]
  );
  const updateShippingAddress = useCallback<
    CheckoutController['updateShippingAddress']
  >((params) => requireReady().updateShippingAddress(params), [requireReady]);
  const applyPromotionCode = useCallback(
    (promotionCode: string) => requireReady().applyPromotionCode(promotionCode),
    [requireReady]
  );
  const removePromotionCode = useCallback(
    () => requireReady().removePromotionCode(),
    [requireReady]
  );
  const runServerUpdate = useCallback<CheckoutController['runServerUpdate']>(
    (serverUpdate) => requireReady().runServerUpdate(serverUpdate),
    [requireReady]
  );
  const clearPaymentOption = useCallback(
    () => requireReady().clearPaymentOption(),
    [requireReady]
  );

  const confirm = useCallback(async (): Promise<CheckoutResult> => {
    const current = requireReady();
    confirmingRef.current = true;
    setLiveStatus('confirming');
    try {
      const result = await current.confirm();
      confirmingRef.current = false;
      if (handleRef.current === current && enabledRef.current) {
        setError(null);
        setSession(current.session);
        const nativeStatus = current.status;
        setLiveStatus(
          nativeStatus === 'confirming' ? 'ready' : hookStatus(nativeStatus)
        );
      }
      return result;
    } catch (caught) {
      confirmingRef.current = false;
      const failure =
        caught instanceof Error
          ? caught
          : new FailedError('The operation failed');
      if (handleRef.current === current && enabledRef.current) {
        setError(failure);
        setLiveStatus('error');
      }
      throw failure;
    }
  }, [requireReady, setLiveStatus]);

  const destroy = useCallback(async () => {
    const current = handleRef.current;
    handleRef.current = null;
    confirmingRef.current = false;
    setController(null);
    setPaymentElement(null);
    setCurrencySelectorElement(null);
    setSession(null);
    setError(null);
    if (enabledRef.current) {
      setLiveStatus('idle');
    }
    if (current) {
      await current.destroy();
    }
  }, [setLiveStatus]);

  const reload = useCallback(() => {
    if (!enabledRef.current) {
      return Promise.reject(new FailedError(DISABLED));
    }
    return new Promise<void>((resolve) => {
      reloadWaiters.current.push(resolve);
      setGeneration((value) => value + 1);
    });
  }, []);

  const aligned = enabled && keyMatches;
  const live = aligned && status !== 'idle';
  return {
    status,
    error: aligned && status === 'error' ? error : null,
    session: live ? session : null,
    paymentElement: live ? paymentElement : null,
    currencySelectorElement: live ? currencySelectorElement : null,
    reload,
    updateEmail,
    updateShippingAddress,
    applyPromotionCode,
    removePromotionCode,
    runServerUpdate,
    clearPaymentOption,
    confirm,
    destroy,
    controller: live && controller?.status !== 'destroyed' ? controller : null,
  };
}
