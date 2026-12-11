import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FailedError,
  TimeoutError,
  useStripeClient,
} from '@stripe/react-native-core';
import { createFlowController, createPaymentSheet } from './paymentSheet';
import type {
  FlowController,
  FlowControllerHookStatus,
  IntentConfiguration,
  PaymentOptionDisplayData,
  PaymentSheetController,
  PaymentSheetHookStatus,
  PaymentSheetResult,
  PresentPaymentSheetOptions,
  UpdateResult,
  UsePaymentSheetOptions,
} from './types/paymentSheet';

const DISABLED = 'Payment Sheet is disabled.';

type SheetHandle = PaymentSheetController &
  Partial<Pick<FlowController, 'confirm' | 'paymentOption'>>;

function useSheet(
  flow: boolean,
  method: string,
  options: UsePaymentSheetOptions
): {
  status: FlowControllerHookStatus;
  error: Error | null;
  paymentOption?: PaymentOptionDisplayData;
  reload: () => void;
  present: (
    presentOptions?: PresentPaymentSheetOptions
  ) => Promise<PaymentSheetResult>;
  update: (patch?: Partial<IntentConfiguration>) => Promise<UpdateResult>;
  confirm?: () => Promise<PaymentSheetResult>;
} {
  const contextClient = useStripeClient();
  const client = options.client ?? contextClient;
  const enabled = options.enabled !== false;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const getConfigurationRef = useRef(options.getConfiguration);
  getConfigurationRef.current = options.getConfiguration;
  const handleRef = useRef<SheetHandle | null>(null);
  const loadToken = useRef(0);
  const [generation, setGeneration] = useState(0);
  const requestKeyRef = useRef({ client, enabled, generation });
  requestKeyRef.current = { client, enabled, generation };
  const [committed, setCommitted] = useState(() => ({
    client,
    enabled,
    generation,
    status: (enabled ? 'loading' : 'idle') as FlowControllerHookStatus,
  }));
  const keyMatches =
    committed.client === client &&
    committed.enabled === enabled &&
    committed.generation === generation;
  const status: FlowControllerHookStatus = !enabled
    ? 'idle'
    : keyMatches
      ? committed.status
      : 'loading';
  const statusRef = useRef(status);
  statusRef.current = status;
  const setStatus = useCallback((next: FlowControllerHookStatus) => {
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
  const stillCurrent = useCallback(
    (current: SheetHandle, started: typeof requestKeyRef.current) =>
      handleRef.current === current &&
      requestKeyRef.current.client === started.client &&
      requestKeyRef.current.enabled === started.enabled &&
      requestKeyRef.current.generation === started.generation,
    []
  );
  const [error, setError] = useState<Error | null>(null);
  const [paymentOption, setPaymentOption] = useState<
    PaymentOptionDisplayData | undefined
  >(undefined);

  useEffect(() => {
    const token = ++loadToken.current;
    const loadTokenAtStart = loadToken.current;
    if (!enabled) {
      setStatus('idle');
      return;
    }
    let alive = true;
    setStatus('loading');
    setError(null);
    setPaymentOption(undefined);
    void (async () => {
      try {
        if (client == null) {
          throw new FailedError(
            `${method} requires a StripeClient. Pass { client } or mount StripeClientProvider.`
          );
        }
        const configuration = await getConfigurationRef.current();
        if (!alive || loadToken.current !== token) {
          return;
        }
        const created = flow
          ? await createFlowController(client, configuration)
          : await createPaymentSheet(client, configuration);
        if (!alive || loadToken.current !== token) {
          // A newer load owns the handle. Destroy only the controller this load created.
          if (handleRef.current !== created) {
            await created.destroy();
          }
          return;
        }
        handleRef.current = created;
        const selected = flow
          ? (created as FlowController).paymentOption
          : undefined;
        setPaymentOption(selected);
        setStatus(selected ? 'selected' : 'ready');
      } catch (caught) {
        if (!alive || loadToken.current !== token) {
          return;
        }
        handleRef.current = null;
        setPaymentOption(undefined);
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
      if (loadTokenAtStart !== token) {
        return;
      }
      const current = handleRef.current;
      handleRef.current = null;
      if (current) {
        void current.destroy();
      }
    };
  }, [client, enabled, flow, generation, method, setStatus]);

  const rejectIfDisabled = (): void => {
    if (!enabledRef.current) {
      throw new FailedError(DISABLED);
    }
  };

  const present = useCallback(
    async (presentOptions?: PresentPaymentSheetOptions) => {
      rejectIfDisabled();
      const current = handleRef.current;
      const liveStatus = statusRef.current;
      if (
        current == null ||
        (liveStatus !== 'ready' && liveStatus !== 'selected')
      ) {
        throw new FailedError('Payment Sheet is not ready.');
      }
      const started = requestKeyRef.current;
      setStatus('presenting');
      try {
        const result = await current.present(presentOptions);
        if (stillCurrent(current, started)) {
          const timedOut =
            result.status === 'failed' && result.error instanceof TimeoutError;
          if (!flow || result.status === 'completed') {
            setStatus('ready');
          } else if (result.status === 'selected') {
            setPaymentOption(result.paymentOption);
            setStatus('selected');
          } else if (result.status === 'canceled' || timedOut) {
            setPaymentOption(undefined);
            setStatus('ready');
          } else if (statusRef.current === 'presenting') {
            setStatus(liveStatus === 'selected' ? 'selected' : 'ready');
          }
        }
        return result;
      } catch (caught) {
        const failure = caught as Error;
        if (stillCurrent(current, started)) {
          setError(failure);
          setStatus('error');
        }
        throw failure;
      }
    },
    [flow, setStatus, stillCurrent]
  );

  const update = useCallback(
    async (patch?: Partial<IntentConfiguration>) => {
      rejectIfDisabled();
      const current = handleRef.current;
      const liveStatus = statusRef.current;
      if (
        current == null ||
        (liveStatus !== 'ready' && liveStatus !== 'selected')
      ) {
        throw new FailedError('Payment Sheet is not ready.');
      }
      const outcome = await current.update(patch ?? {});
      if (outcome === 'succeeded' && flow && handleRef.current === current) {
        const option = current.paymentOption;
        setPaymentOption(option);
        setStatus(option ? 'selected' : 'ready');
      }
      return outcome;
    },
    [flow, setStatus]
  );

  const confirm = useCallback(async () => {
    rejectIfDisabled();
    const current = handleRef.current;
    const liveStatus = statusRef.current;
    if (current?.confirm == null || liveStatus !== 'selected') {
      throw new FailedError('Payment Sheet is not ready to confirm.');
    }
    const started = requestKeyRef.current;
    setStatus('confirming');
    try {
      const result = await current.confirm();
      if (stillCurrent(current, started)) {
        if (result.status === 'selected') {
          setPaymentOption(result.paymentOption);
          setStatus('selected');
        } else if (result.status === 'failed' || result.status === 'canceled') {
          setStatus('selected');
        } else {
          setStatus('ready');
        }
      }
      return result;
    } catch (caught) {
      const failure = caught as Error;
      if (stillCurrent(current, started)) {
        setError(failure);
        setStatus('error');
      }
      throw failure;
    }
  }, [setStatus, stillCurrent]);

  const reload = useCallback(() => {
    setGeneration((value) => value + 1);
  }, []);

  const aligned = enabled && keyMatches;
  const effectiveStatus = status;
  const effectiveError = aligned && status === 'error' ? error : null;
  const effectivePaymentOption = aligned ? paymentOption : undefined;

  return {
    status: effectiveStatus,
    error: effectiveError,
    paymentOption: effectivePaymentOption,
    reload,
    present,
    update,
    ...(flow ? { confirm } : {}),
  };
}

export function usePaymentSheet(options: UsePaymentSheetOptions): {
  status: PaymentSheetHookStatus;
  error: Error | null;
  reload: () => void;
  present: (
    presentOptions?: PresentPaymentSheetOptions
  ) => Promise<PaymentSheetResult>;
  update: (patch?: Partial<IntentConfiguration>) => Promise<UpdateResult>;
} {
  const sheet = useSheet(false, 'usePaymentSheet', options);
  return {
    status: sheet.status as PaymentSheetHookStatus,
    error: sheet.error,
    reload: sheet.reload,
    present: sheet.present,
    update: sheet.update,
  };
}

export function useFlowController(options: UsePaymentSheetOptions): {
  status: FlowControllerHookStatus;
  error: Error | null;
  paymentOption?: PaymentOptionDisplayData;
  reload: () => void;
  present: (
    presentOptions?: PresentPaymentSheetOptions
  ) => Promise<PaymentSheetResult>;
  update: (patch?: Partial<IntentConfiguration>) => Promise<UpdateResult>;
  confirm: () => Promise<PaymentSheetResult>;
} {
  const sheet = useSheet(true, 'useFlowController', options);
  return {
    status: sheet.status,
    error: sheet.error,
    paymentOption: sheet.paymentOption,
    reload: sheet.reload,
    present: sheet.present,
    update: sheet.update,
    confirm: sheet.confirm as () => Promise<PaymentSheetResult>,
  };
}
