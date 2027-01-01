import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CanceledError,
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
import { asError } from './internal/useNativeController';
import {
  createPlatformPayPaymentMethod,
  type PlatformPayPaymentMethod,
} from './platformPay';
import type * as PaymentIntent from './types/paymentIntent';
import type * as PaymentMethod from './types/paymentMethod';
import type { PaymentMethodParams } from './types/platformPay';
import type * as SetupIntent from './types/setupIntent';

/**
 * Status of a headless payment hook.
 *
 * `idle` means ready to call. `loading` means a call is in flight. `error`
 * means the last finished call failed; see `error`. A successful call returns
 * to `idle`. The loading guard is for a call from the same hook: while that
 * call is still open, `status` stays `loading` even if a later call from this
 * hook fails at once. A call from another hook can report `error` while the
 * first is open, because native allows one open confirmation across
 * `confirmPayment`, `confirmSetupIntent`, `handleNextAction` and
 * `handleNextActionForSetup`. `useCreatePlatformPayPaymentMethod` returns to
 * `idle` after a cancel.
 */
export type HeadlessStatus = 'idle' | 'loading' | 'error';

/**
 * Options for a headless payment hook.
 */
export type HeadlessOptions = {
  /**
   * Confirm and next-action hooks run on the client passed in on Android. On iOS they use the installed client, so mount a root `StripeClientProvider` or call `installStripeClient` first. A different client, or a drifted `STPAPIClient.shared`, fails with `stripeErrorCode: 'client_mismatch'`. `useCreatePaymentMethod` and `useCreateTokenForCVCUpdate` run on the client passed in. `useCreatePlatformPayPaymentMethod` runs on the installed client.
   * When omitted, the hook uses the client from `StripeClientProvider`.
   */
  client?: StripeClient;
};

type BoundCallBehavior = {
  skipStateWhenUnmounted?: boolean;
  cancelIsIdle?: boolean;
};

function useBoundCall<Args extends unknown[], Result>(
  options: HeadlessOptions | undefined,
  method: string,
  fn: (client: StripeClient, ...args: Args) => Promise<Result>,
  behavior?: BoundCallBehavior
): {
  call: (...args: Args) => Promise<Result>;
  status: HeadlessStatus;
  error: Error | null;
} {
  const contextClient = useStripeClient();
  const client = options?.client ?? contextClient;
  const [status, setStatus] = useState<HeadlessStatus>('idle');
  const [error, setError] = useState<Error | null>(null);
  const inFlight = useRef(0);
  const mounted = useRef(true);
  const skipStateWhenUnmounted = behavior?.skipStateWhenUnmounted === true;
  const cancelIsIdle = behavior?.cancelIsIdle === true;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const call = useCallback(
    async (...args: Args) => {
      const canUpdateState = !skipStateWhenUnmounted || mounted.current;
      if (client == null) {
        const failure = new FailedError(
          `${method} requires a StripeClient. Pass { client } or mount StripeClientProvider.`
        );
        if (canUpdateState && inFlight.current === 0) {
          setStatus('error');
          setError(failure);
        }
        throw failure;
      }
      inFlight.current += 1;
      if (canUpdateState) {
        setStatus('loading');
        setError(null);
      }
      try {
        const result = await fn(client, ...args);
        inFlight.current -= 1;
        if (
          (!skipStateWhenUnmounted || mounted.current) &&
          inFlight.current === 0
        ) {
          setStatus('idle');
          setError(null);
        }
        return result;
      } catch (caught) {
        const failure = asError(caught);
        inFlight.current -= 1;
        if (
          (!skipStateWhenUnmounted || mounted.current) &&
          inFlight.current === 0
        ) {
          if (cancelIsIdle && failure instanceof CanceledError) {
            setStatus('idle');
            setError(null);
          } else {
            setStatus('error');
            setError(failure);
          }
        }
        throw caught;
      }
    },
    [cancelIsIdle, client, fn, method, skipStateWhenUnmounted]
  );

  return { call, status, error };
}

/**
 * Confirms a PaymentIntent and reports loading and error state. Prefer Payment
 * Sheet or Embedded Payment Element when you do not need a custom form.
 *
 * Android runs on the client passed in. On iOS this call uses the installed client, so mount a root `StripeClientProvider` or call `installStripeClient` first. A client that differs from the installed one, or a drifted `STPAPIClient.shared`, fails with `stripeErrorCode: 'client_mismatch'`.
 *
 * @param options Optional client. When omitted, the hook uses `StripeClientProvider`. The returned function rejects if neither is available.
 * @returns Bound `confirmPayment`, plus `status` and `error`.
 * @example
 * ```ts
 * function PayButton({ client, clientSecret }: { client: StripeClient; clientSecret: string }) {
 *   const { confirmPayment, status, error } = useConfirmPayment({ client });
 *   return (
 *     <>
 *       {status === 'error' && error ? <Text>{error.message}</Text> : null}
 *       <Button
 *         title="Pay"
 *         disabled={status === 'loading'}
 *         onPress={async () => {
 *           try {
 *             const paymentIntent = await confirmPayment(clientSecret, {
 *               paymentMethodType: 'Card',
 *             });
 *             console.log(paymentIntent.status);
 *           } catch {
 *             // shown through error
 *           }
 *         }}
 *       />
 *     </>
 *   );
 * }
 * ```
 */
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

/**
 * Confirms a SetupIntent and reports loading and error state.
 *
 * Android runs on the client passed in. On iOS this call uses the installed client, so mount a root `StripeClientProvider` or call `installStripeClient` first. A client that differs from the installed one, or a drifted `STPAPIClient.shared`, fails with `stripeErrorCode: 'client_mismatch'`.
 *
 * @param options Optional client. When omitted, the hook uses `StripeClientProvider`. The returned function rejects if neither is available.
 * @returns Bound `confirmSetupIntent`, plus `status` and `error`.
 * @example
 * ```ts
 * function SavePaymentMethodButton({ client, clientSecret }: { client: StripeClient; clientSecret: string }) {
 *   const { confirmSetupIntent, status, error } = useConfirmSetupIntent({ client });
 *   return (
 *     <>
 *       {status === 'error' && error ? <Text>{error.message}</Text> : null}
 *       <Button
 *         title="Save card"
 *         disabled={status === 'loading'}
 *         onPress={async () => {
 *           try {
 *             const setupIntent = await confirmSetupIntent(clientSecret, {
 *               paymentMethodType: 'Card',
 *             });
 *             console.log(setupIntent.status);
 *           } catch {
 *             // shown through error
 *           }
 *         }}
 *       />
 *     </>
 *   );
 * }
 * ```
 */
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

/**
 * Completes a PaymentIntent that is already in `requires_action`, and reports
 * loading and error state. Call this only when the intent is already waiting
 * on a next action.
 *
 * Android runs on the client passed in. On iOS this call uses the installed client, so mount a root `StripeClientProvider` or call `installStripeClient` first. A client that differs from the installed one, or a drifted `STPAPIClient.shared`, fails with `stripeErrorCode: 'client_mismatch'`.
 *
 * @param options Optional client. When omitted, the hook uses `StripeClientProvider`. The returned function rejects if neither is available.
 * @returns Bound `handleNextAction`, plus `status` and `error`.
 * @example
 * ```ts
 * function AuthenticatePaymentScreen({ client, clientSecret }: { client: StripeClient; clientSecret: string }) {
 *   const { handleNextAction, status, error } = useHandleNextAction({ client });
 *   return (
 *     <>
 *       {status === 'error' && error ? <Text>{error.message}</Text> : null}
 *       <Button
 *         title="Continue"
 *         disabled={status === 'loading'}
 *         onPress={async () => {
 *           try {
 *             const paymentIntent = await handleNextAction(
 *               clientSecret,
 *               'myapp://stripe-redirect'
 *             );
 *             if (paymentIntent.status === 'Succeeded') {
 *               // navigate to success
 *             }
 *           } catch {
 *             // shown through error
 *           }
 *         }}
 *       />
 *     </>
 *   );
 * }
 * ```
 */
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

/**
 * Completes a SetupIntent that is already in `requires_action`, and reports
 * loading and error state.
 *
 * Android runs on the client passed in. On iOS this call uses the installed client, so mount a root `StripeClientProvider` or call `installStripeClient` first. A client that differs from the installed one, or a drifted `STPAPIClient.shared`, fails with `stripeErrorCode: 'client_mismatch'`.
 *
 * @param options Optional client. When omitted, the hook uses `StripeClientProvider`. The returned function rejects if neither is available.
 * @returns Bound `handleNextActionForSetup`, plus `status` and `error`.
 * @example
 * ```ts
 * function AuthenticateSetupScreen({ client, clientSecret }: { client: StripeClient; clientSecret: string }) {
 *   const { handleNextActionForSetup, status, error } = useHandleNextActionForSetup({ client });
 *   return (
 *     <>
 *       {status === 'error' && error ? <Text>{error.message}</Text> : null}
 *       <Button
 *         title="Continue"
 *         disabled={status === 'loading'}
 *         onPress={async () => {
 *           try {
 *             const setupIntent = await handleNextActionForSetup(
 *               clientSecret,
 *               'myapp://stripe-redirect'
 *             );
 *             if (setupIntent.status === 'Succeeded') {
 *               // navigate back to payment methods
 *             }
 *           } catch {
 *             // shown through error
 *           }
 *         }}
 *       />
 *     </>
 *   );
 * }
 * ```
 */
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

/**
 * Creates a PaymentMethod from collected details and reports loading and error
 * state. Does not confirm an intent.
 *
 * Runs on the client passed in, or the client from `StripeClientProvider`. The call does not install that client.
 *
 * @param options Optional client. When omitted, the hook uses `StripeClientProvider`. The returned function rejects if neither is available.
 * @returns Bound `createPaymentMethod`, plus `status` and `error`.
 * @example
 * ```ts
 * function SaveCardButton({ client }: { client: StripeClient }) {
 *   const { createPaymentMethod, status, error } = useCreatePaymentMethod({ client });
 *   return (
 *     <>
 *       {status === 'error' && error ? <Text>{error.message}</Text> : null}
 *       <Button
 *         title="Save card"
 *         disabled={status === 'loading'}
 *         onPress={async () => {
 *           try {
 *             const paymentMethod = await createPaymentMethod({
 *               paymentMethodType: 'Card',
 *               paymentMethodData: {
 *                 billingDetails: { name: 'Jane Doe' },
 *               },
 *             });
 *             // send paymentMethod.id to your server
 *           } catch {
 *             // shown through error
 *           }
 *         }}
 *       />
 *     </>
 *   );
 * }
 * ```
 */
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

/**
 * Creates a short-lived CVC token for updating a saved card, and reports
 * loading and error state.
 *
 * Runs on the client passed in, or the client from `StripeClientProvider`. The call does not install that client.
 *
 * @param options Optional client. When omitted, the hook uses `StripeClientProvider`. The returned function rejects if neither is available.
 * @returns Bound `createTokenForCVCUpdate`, plus `status` and `error`.
 * @example
 * ```ts
 * function UpdateCvcButton({ client, cvc }: { client: StripeClient; cvc: string }) {
 *   const { createTokenForCVCUpdate, status, error } = useCreateTokenForCVCUpdate({ client });
 *   return (
 *     <>
 *       {status === 'error' && error ? <Text>{error.message}</Text> : null}
 *       <Button
 *         title="Update CVC"
 *         disabled={status === 'loading'}
 *         onPress={async () => {
 *           try {
 *             const tokenId = await createTokenForCVCUpdate(cvc);
 *             // send tokenId to your server
 *           } catch {
 *             // shown through error
 *           }
 *         }}
 *       />
 *     </>
 *   );
 * }
 * ```
 */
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

/**
 * Presents Apple Pay or Google Pay, creates a PaymentMethod, and reports
 * loading and error state. Does not confirm an intent.
 *
 * Pass the installed client. The native Platform Pay methods do not take a
 * per-call client yet, so this call runs on the installed client: mount a root
 * `StripeClientProvider` or call `installStripeClient` first. When `client` is
 * omitted, the hook uses `StripeClientProvider`. A cancel returns `status` to
 * `idle`.
 *
 * @param options Optional client. When omitted, the hook uses `StripeClientProvider`. The returned function rejects if neither is available.
 * @returns Bound `createPlatformPayPaymentMethod`, plus `status` and `error`.
 * @example
 * ```ts
 * function SaveWalletButton() {
 *   const { createPlatformPayPaymentMethod, status, error } =
 *     useCreatePlatformPayPaymentMethod();
 *   return (
 *     <>
 *       {status === 'error' && error ? <Text>{error.message}</Text> : null}
 *       <Button
 *         title="Add from wallet"
 *         disabled={status === 'loading'}
 *         onPress={async () => {
 *           try {
 *             const { paymentMethod } = await createPlatformPayPaymentMethod({
 *               applePay: {
 *                 cartItems: [
 *                   {
 *                     label: 'Example, Inc.',
 *                     amount: '0.00',
 *                     paymentType: PlatformPay.PaymentType.Immediate,
 *                   },
 *                 ],
 *                 merchantCountryCode: 'US',
 *                 currencyCode: 'USD',
 *               },
 *             });
 *             // send paymentMethod.id to your server to attach
 *           } catch {
 *             // shown through error, unless the customer canceled
 *           }
 *         }}
 *       />
 *     </>
 *   );
 * }
 * ```
 */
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
    createPlatformPayPaymentMethod,
    { skipStateWhenUnmounted: true, cancelIsIdle: true }
  );
  return {
    createPlatformPayPaymentMethod: bound.call,
    status: bound.status,
    error: bound.error,
  };
}
