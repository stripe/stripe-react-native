import { useCallback, useRef, useState } from 'react';
import { FailedError } from '@stripe/react-native-core';
import {
  collectPaymentMethod,
  getCryptoTokenDisplayData,
  isSamsungPaySupported,
  performCheckout,
  registerWalletAddress,
} from './checkout';
import { useOnrampAction, useOnrampProbe } from './hookCore';
import { isSourceOf } from './session';
import { useOnrampSource } from './source';
import { useLatest } from './useLatest';
import type {
  CollectPaymentMethodSuccess,
  CryptoPaymentToken,
  KycInfo,
  OnrampActionStatus,
  OnrampHookOptions,
  OnrampProbeStatus,
  OnrampPlatformPayParams,
  OnrampRetryHookOptions,
  OnrampSession,
  OnrampSource,
  PaymentMethodDisplayData,
  RegisterWalletAddressParams,
} from './types';

const NOT_COLLECTED =
  'createCryptoPaymentToken requires a payment method. Call collect first.';

type Collected = {
  session: OnrampSession;
  success: CollectPaymentMethodSuccess;
};

/** The collected payment method, while its session is still the live one. */
function currentFor(
  collected: Collected | null,
  source: OnrampSource | null
): CollectPaymentMethodSuccess | null {
  if (collected == null || source == null) {
    return null;
  }
  const { session, success } = collected;
  return session.status === 'ready' && isSourceOf(source, session)
    ? success
    : null;
}

/** Preview. Registers a wallet address. Retries once after an auth error. */
export function useRegisterWalletAddress(
  options: OnrampRetryHookOptions & {
    getWallet: () => Promise<RegisterWalletAddressParams>;
  }
): {
  status: OnrampActionStatus;
  error: Error | null;
  canSubmit: boolean;
  submit: () => Promise<void>;
} {
  const latest = useLatest(options);
  const action = useOnrampAction<void>({
    name: 'useRegisterWalletAddress',
    onramp: options.onramp,
    enabled: options.enabled,
    retry: options.retry !== false,
  });
  const { execute } = action;
  const submit = useCallback(
    () =>
      execute(async (session) =>
        registerWalletAddress(session, await latest.current.getWallet())
      ),
    [execute, latest]
  );
  return {
    status: action.status,
    error: action.error,
    canSubmit: action.can,
    submit,
  };
}

/**
 * Preview. Checks whether Samsung Pay can collect a payment method. Loads
 * when the session is ready.
 */
export function useIsSamsungPaySupported(options: OnrampHookOptions = {}): {
  status: OnrampProbeStatus;
  supported: boolean | undefined;
  error: Error | null;
  reload: () => Promise<void>;
} {
  const enabled = options.enabled !== false;
  const probe = useOnrampProbe(
    {
      name: 'useIsSamsungPaySupported',
      onramp: options.onramp,
      autoLoad: enabled,
      manual: enabled,
      retry: false,
    },
    isSamsungPaySupported
  );
  const { load } = probe;
  const reload = useCallback(() => load().then(() => undefined), [load]);
  return {
    status: probe.status,
    supported: probe.value,
    error: probe.error,
    reload,
  };
}

/**
 * Preview. Builds display data for a crypto payment token. Loads when the
 * session is ready, and again when the token's details change.
 */
export function useCryptoTokenDisplayData(
  options: OnrampHookOptions & { token: CryptoPaymentToken }
): {
  status: OnrampProbeStatus;
  displayData: PaymentMethodDisplayData | undefined;
  error: Error | null;
  reload: () => Promise<void>;
} {
  const enabled = options.enabled !== false;
  const { token } = options;
  const probe = useOnrampProbe(
    {
      name: 'useCryptoTokenDisplayData',
      onramp: options.onramp,
      autoLoad: enabled,
      manual: enabled,
      retry: false,
      key: JSON.stringify(token),
    },
    (session) => getCryptoTokenDisplayData(session, token)
  );
  const { load } = probe;
  const reload = useCallback(() => load().then(() => undefined), [load]);
  return {
    status: probe.status,
    displayData: probe.value,
    error: probe.error,
    reload,
  };
}

/** Preview. Options for `useCollectPaymentMethod`. */
export type UseCollectPaymentMethodOptions = OnrampHookOptions &
  (
    | { paymentMethod: 'Card' | 'BankAccount' | 'CardAndBankAccount' }
    | {
        paymentMethod: 'PlatformPay' | 'SamsungPay';
        platformPayParams: OnrampPlatformPayParams;
      }
  );

/**
 * Preview. Collects a payment method and keeps its display data. A canceled
 * or failed collect keeps the previous payment method, as the native SDKs do.
 * Log out or a new session clears it. `createCryptoPaymentToken` mints a token
 * for the session's current payment method selection.
 */
export function useCollectPaymentMethod(
  options: UseCollectPaymentMethodOptions
): {
  status: OnrampActionStatus;
  displayData: PaymentMethodDisplayData | undefined;
  kycInfo: KycInfo | undefined;
  error: Error | null;
  canCollect: boolean;
  collect: () => Promise<CollectPaymentMethodSuccess>;
  createCryptoPaymentToken: () => Promise<string>;
} {
  const latest = useLatest(options);
  const action = useOnrampAction<CollectPaymentMethodSuccess>({
    name: 'useCollectPaymentMethod',
    onramp: options.onramp,
    enabled: options.enabled,
    retry: false,
  });
  const { execute } = action;
  const source = useOnrampSource(options.onramp);
  const sourceRef = useLatest(source);
  const collectedRef = useRef<Collected | null>(null);
  const [collected, setCollected] = useState<Collected | null>(null);
  const collect = useCallback(
    () =>
      execute(async (session) => {
        const current = latest.current;
        const success =
          current.paymentMethod === 'PlatformPay' ||
          current.paymentMethod === 'SamsungPay'
            ? await collectPaymentMethod(
                session,
                current.paymentMethod,
                current.platformPayParams
              )
            : await collectPaymentMethod(session, current.paymentMethod);
        const next = { session, success };
        collectedRef.current = next;
        setCollected(next);
        return success;
      }),
    [execute, latest]
  );
  const createCryptoPaymentToken = useCallback(() => {
    const current = currentFor(collectedRef.current, sourceRef.current.session);
    if (current == null) {
      return Promise.reject(new FailedError(NOT_COLLECTED));
    }
    return current.createCryptoPaymentToken();
  }, [sourceRef]);
  const shown = currentFor(collected, source.session);
  return {
    status: action.status,
    displayData: shown?.displayData,
    kycInfo: shown?.kycInfo,
    error: action.error,
    canCollect: action.can,
    collect,
    createCryptoPaymentToken,
  };
}

/** Preview. Fetches an onramp session id, then runs checkout. */
export function useCheckout(
  options: OnrampHookOptions & {
    getSessionId: () => Promise<string>;
    getCheckoutClientSecret: (onrampSessionId: string) => Promise<string>;
  }
): {
  status: OnrampActionStatus;
  error: Error | null;
  canPresent: boolean;
  present: () => Promise<void>;
} {
  const latest = useLatest(options);
  const action = useOnrampAction<void>({
    name: 'useCheckout',
    onramp: options.onramp,
    enabled: options.enabled,
    retry: false,
  });
  const { execute } = action;
  const present = useCallback(
    () =>
      execute(async (session) => {
        const sessionId = await latest.current.getSessionId();
        return performCheckout(session, sessionId, (id) =>
          latest.current.getCheckoutClientSecret(id)
        );
      }),
    [execute, latest]
  );
  return {
    status: action.status,
    error: action.error,
    canPresent: action.can,
    present,
  };
}
