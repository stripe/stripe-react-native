import { useCallback, useRef, useState } from 'react';
import {
  FailedError,
  useStripeClient,
  type StripeClient,
} from '@stripe/react-native-core';
import {
  confirmPayment,
  confirmSetupIntent,
  createPaymentMethod,
  createTokenForCVCUpdate,
  handleNextAction,
  handleNextActionForSetup,
} from './headless';
import { createPlatformPayPaymentMethod } from './platformPay';
import type { PaymentMethodParams } from './types/platformPay';
import type { PlatformPayPaymentMethod } from './types/platformPayApi';
import type * as PaymentIntent from './types/paymentIntent';
import type * as PaymentMethod from './types/paymentMethod';
import type * as SetupIntent from './types/setupIntent';

export type HeadlessStatus = 'idle' | 'loading' | 'error';

export type HeadlessOptions = {
  client?: StripeClient;
};

function useBoundCall<Args extends unknown[], Result>(
  options: HeadlessOptions | undefined,
  method: string,
  fn: (client: StripeClient, ...args: Args) => Promise<Result>
): {
  call: (...args: Args) => Promise<Result>;
  status: HeadlessStatus;
  error: Error | null;
} {
  const contextClient = useStripeClient();
  const client = options?.client ?? contextClient;
  const [status, setStatus] = useState<HeadlessStatus>('idle');
  const [error, setError] = useState<Error | null>(null);
  const latestCallRef = useRef(0);

  const call = useCallback(
    async (...args: Args) => {
      const callId = ++latestCallRef.current;
      if (client == null) {
        const failure = new FailedError(
          `${method} requires a StripeClient. Pass { client } or mount StripeClientProvider.`
        );
        setStatus('error');
        setError(failure);
        throw failure;
      }
      setStatus('loading');
      setError(null);
      try {
        const result = await fn(client, ...args);
        if (callId === latestCallRef.current) {
          setStatus('idle');
        }
        return result;
      } catch (caught) {
        const failure = caught as Error;
        if (callId === latestCallRef.current) {
          setStatus('error');
          setError(failure);
        }
        throw failure;
      }
    },
    [client, fn, method]
  );

  return { call, status, error };
}

export function useConfirmPayment(options?: HeadlessOptions): {
  confirmPayment: (
    clientSecret: string,
    params?: PaymentIntent.ConfirmParams,
    confirmOptions?: PaymentIntent.ConfirmOptions
  ) => Promise<PaymentIntent.Result>;
  status: HeadlessStatus;
  error: Error | null;
} {
  const bound = useBoundCall(options, 'confirmPayment', confirmPayment);
  return {
    confirmPayment: bound.call,
    status: bound.status,
    error: bound.error,
  };
}

export function useConfirmSetupIntent(options?: HeadlessOptions): {
  confirmSetupIntent: (
    clientSecret: string,
    params: SetupIntent.ConfirmParams,
    confirmOptions?: SetupIntent.ConfirmOptions
  ) => Promise<SetupIntent.Result>;
  status: HeadlessStatus;
  error: Error | null;
} {
  const bound = useBoundCall(options, 'confirmSetupIntent', confirmSetupIntent);
  return {
    confirmSetupIntent: bound.call,
    status: bound.status,
    error: bound.error,
  };
}

export function useHandleNextAction(options?: HeadlessOptions): {
  handleNextAction: (
    clientSecret: string,
    returnURL?: string
  ) => Promise<PaymentIntent.Result>;
  status: HeadlessStatus;
  error: Error | null;
} {
  const bound = useBoundCall(options, 'handleNextAction', handleNextAction);
  return {
    handleNextAction: bound.call,
    status: bound.status,
    error: bound.error,
  };
}

export function useHandleNextActionForSetup(options?: HeadlessOptions): {
  handleNextActionForSetup: (
    clientSecret: string,
    returnURL?: string
  ) => Promise<SetupIntent.Result>;
  status: HeadlessStatus;
  error: Error | null;
} {
  const bound = useBoundCall(
    options,
    'handleNextActionForSetup',
    handleNextActionForSetup
  );
  return {
    handleNextActionForSetup: bound.call,
    status: bound.status,
    error: bound.error,
  };
}

export function useCreatePaymentMethod(options?: HeadlessOptions): {
  createPaymentMethod: (
    params: PaymentMethod.CreateParams,
    createOptions?: PaymentMethod.CreateOptions
  ) => Promise<PaymentMethod.Result>;
  status: HeadlessStatus;
  error: Error | null;
} {
  const bound = useBoundCall(
    options,
    'createPaymentMethod',
    createPaymentMethod
  );
  return {
    createPaymentMethod: bound.call,
    status: bound.status,
    error: bound.error,
  };
}

export function useCreateTokenForCVCUpdate(options?: HeadlessOptions): {
  createTokenForCVCUpdate: (cvc: string) => Promise<string>;
  status: HeadlessStatus;
  error: Error | null;
} {
  const bound = useBoundCall(
    options,
    'createTokenForCVCUpdate',
    createTokenForCVCUpdate
  );
  return {
    createTokenForCVCUpdate: bound.call,
    status: bound.status,
    error: bound.error,
  };
}

export function useCreatePlatformPayPaymentMethod(options?: HeadlessOptions): {
  createPlatformPayPaymentMethod: (
    params: PaymentMethodParams
  ) => Promise<PlatformPayPaymentMethod>;
  status: HeadlessStatus;
  error: Error | null;
} {
  const bound = useBoundCall(
    options,
    'createPlatformPayPaymentMethod',
    createPlatformPayPaymentMethod
  );
  return {
    createPlatformPayPaymentMethod: bound.call,
    status: bound.status,
    error: bound.error,
  };
}
