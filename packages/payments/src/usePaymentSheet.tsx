import { useCallback, useEffect, useRef, useState } from 'react';
import { FailedError, useStripeClient } from '@stripe/react-native-core';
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
  const [status, setStatus] = useState<FlowControllerHookStatus>(
    enabled ? 'loading' : 'idle'
  );
  const statusRef = useRef(status);
  statusRef.current = status;
  const [error, setError] = useState<Error | null>(null);
  const [paymentOption, setPaymentOption] = useState<
    PaymentOptionDisplayData | undefined
  >(undefined);

  useEffect(() => {
    const token = ++loadToken.current;
    if (!enabled) {
      return;
    }
    let alive = true;
    setStatus('loading');
    setError(null);
    void (async () => {
      try {
        if (client == null) {
          throw new FailedError(
            `${method} requires a StripeClient. Pass { client } or mount StripeClientProvider.`
          );
        }
        const configuration = await getConfigurationRef.current();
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
      // This load's token was captured above. The ref is read to see whether a newer load replaced it.
      // eslint-disable-next-line react-hooks/exhaustive-deps -- cleanup must compare the live token
      if (loadToken.current !== token) {
        return;
      }
      const current = handleRef.current;
      handleRef.current = null;
      if (current) {
        void current.destroy();
      }
    };
  }, [client, enabled, flow, generation, method]);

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
      setStatus('presenting');
      try {
        const result = await current.present(presentOptions);
        if (flow && result.status === 'selected') {
          setPaymentOption(result.paymentOption);
          setStatus('selected');
        } else {
          setStatus('ready');
        }
        return result;
      } catch (caught) {
        const failure = caught as Error;
        setError(failure);
        setStatus('error');
        throw failure;
      }
    },
    [flow]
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
    [flow]
  );

  const confirm = useCallback(async () => {
    rejectIfDisabled();
    const current = handleRef.current;
    const liveStatus = statusRef.current;
    if (current?.confirm == null || liveStatus !== 'selected') {
      throw new FailedError('Payment Sheet is not ready to confirm.');
    }
    setStatus('confirming');
    try {
      const result = await current.confirm();
      if (result.status === 'selected') {
        setPaymentOption(result.paymentOption);
        setStatus('selected');
      } else if (result.status === 'failed') {
        setStatus('selected');
      } else {
        setStatus('ready');
      }
      return result;
    } catch (caught) {
      const failure = caught as Error;
      setError(failure);
      setStatus('error');
      throw failure;
    }
  }, []);

  const reload = useCallback(() => {
    setGeneration((value) => value + 1);
  }, []);

  const effectiveStatus = enabled ? status : 'idle';
  const effectiveError = enabled && status === 'error' ? error : null;
  const effectivePaymentOption = enabled ? paymentOption : undefined;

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
