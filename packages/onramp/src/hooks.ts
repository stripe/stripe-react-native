import { useCallback, useEffect, useRef, useState } from 'react';
import { FailedError } from '@stripe/react-native-core';
import { useOnrampContext } from './context';
import {
  attachKycInfo,
  authenticateUserWithToken,
  authorize,
  collectPaymentMethod,
  createCryptoPaymentToken,
  deleteWalletAddress,
  fulfillKycRequirements,
  getCryptoTokenDisplayData,
  getWalletOwnershipChallenge,
  hasLinkAccount,
  isAuthError,
  isSamsungPaySupported,
  logOut,
  performCheckout,
  presentKycInfoVerification,
  presentKycInfoVerificationAddress,
  presentTermsAndConditionsIfNeeded,
  presentTermsOfServiceIfNeeded,
  presentUserAttestation,
  refreshLinkAuth,
  registerLinkUser,
  registerWalletAddress,
  retrieveMissingIdentifiers,
  sessionAuthIntentId,
  submitIdentifiers,
  submitWalletOwnershipSignature,
  updatePhoneNumber,
  verifyIdentity,
} from './onramp';
import type {
  Address,
  AuthorizeSuccess,
  ComplianceIdentifier,
  ComplianceIdentifierRequirements,
  CollectPaymentMethodSuccess,
  CryptoConsumerWallet,
  CryptoPaymentToken,
  FulfillKycRequirementsSuccess,
  KycInfo,
  LinkUserInfo,
  OnrampPlatformPayParams,
  OnrampSession,
  PartnerTermsSuccess,
  PaymentMethodDisplayData,
  PresentKycInfoVerificationResult,
  RegisterWalletAddressParams,
  SubmitIdentifiersSuccess,
  WalletOwnershipChallenge,
} from './types';
import type { UseOnrampResult } from './useOnramp';

const NOT_READY = 'Onramp is not ready.';
const LOAD_FAILED = 'The operation failed';

function asError(caught: unknown): Error {
  return caught instanceof Error ? caught : new FailedError(LOAD_FAILED);
}

function resolveSession(
  onramp?: OnrampSession | UseOnrampResult
): OnrampSession | null {
  if (onramp == null) {
    return null;
  }
  if ('destroy' in onramp && 'status' in onramp && !('reload' in onramp)) {
    return onramp.status === 'ready' ? onramp : null;
  }
  const hook = onramp as UseOnrampResult;
  return hook.status === 'ready' ? hook.session : null;
}

function useResolvedSession(
  onramp?: OnrampSession | UseOnrampResult
): OnrampSession | null {
  const context = useOnrampContext();
  if (onramp != null) {
    return resolveSession(onramp);
  }
  if (context?.status === 'ready') {
    return context.session;
  }
  return null;
}

type LookupStatus = 'idle' | 'loading' | 'ready' | 'error';

function useLookup<T>(
  enabled: boolean,
  session: OnrampSession | null,
  lookupKey: string,
  load: (session: OnrampSession, lookupKey: string) => Promise<T>,
  retry = false
): {
  status: LookupStatus;
  value: T | undefined;
  error: Error | null;
  reload: () => Promise<void>;
  load: () => Promise<T | undefined>;
} {
  const [status, setStatus] = useState<LookupStatus>(
    enabled ? 'loading' : 'idle'
  );
  const [value, setValue] = useState<T | undefined>(undefined);
  const [error, setError] = useState<Error | null>(null);
  const loadRef = useRef(load);
  loadRef.current = load;
  const token = useRef(0);

  const run = useCallback(
    async (manual = false) => {
      const current = ++token.current;
      if (!enabled && !manual) {
        setStatus('idle');
        setValue(undefined);
        setError(null);
        return;
      }
      if (session == null) {
        setStatus(enabled ? 'loading' : 'idle');
        setValue(undefined);
        setError(null);
        return;
      }
      setStatus('loading');
      setError(null);
      try {
        let next: T;
        try {
          next = await loadRef.current(session, lookupKey);
        } catch (caught) {
          if (
            retry &&
            isAuthError(caught) &&
            sessionAuthIntentId(session) != null
          ) {
            const refreshed = await refreshLinkAuth(session);
            if (refreshed.status !== 'consented') {
              throw caught;
            }
            next = await loadRef.current(session, lookupKey);
          } else {
            throw caught;
          }
        }
        if (token.current !== current) {
          return next;
        }
        setValue(next);
        setStatus('ready');
        return next;
      } catch (caught) {
        if (token.current !== current) {
          throw caught;
        }
        setValue(undefined);
        setError(asError(caught));
        setStatus('error');
        throw caught;
      }
    },
    [enabled, session, lookupKey, retry]
  );

  useEffect(() => {
    run().catch(() => undefined);
  }, [run]);

  return {
    status,
    value,
    error,
    reload: async () => {
      await run().catch(() => undefined);
    },
    load: () => run(true),
  };
}

type ActionStatus = 'idle' | 'pending' | 'completed' | 'error';

function useAction<T>(
  enabled: boolean,
  session: OnrampSession | null,
  retry: boolean,
  run: (session: OnrampSession) => Promise<T>
): {
  status: ActionStatus;
  result: T | undefined;
  error: Error | null;
  canRun: boolean;
  invoke: () => Promise<T>;
  invokeWith: (action: (session: OnrampSession) => Promise<T>) => Promise<T>;
} {
  const [status, setStatus] = useState<ActionStatus>('idle');
  const [result, setResult] = useState<T | undefined>(undefined);
  const [error, setError] = useState<Error | null>(null);
  const pending = useRef(false);
  const token = useRef(0);
  const runRef = useRef(run);
  runRef.current = run;

  useEffect(() => {
    token.current += 1;
    pending.current = false;
    setStatus('idle');
    setResult(undefined);
    setError(null);
  }, [session]);

  const invokeWith = useCallback(
    async (action: (ready: OnrampSession) => Promise<T>) => {
      if (session == null) {
        throw new FailedError(NOT_READY);
      }
      if (pending.current) {
        throw new FailedError('An Onramp action is already in progress.');
      }
      const current = ++token.current;
      pending.current = true;
      setStatus('pending');
      setError(null);
      try {
        let next: T;
        try {
          next = await action(session);
        } catch (caught) {
          if (
            retry &&
            isAuthError(caught) &&
            sessionAuthIntentId(session) != null
          ) {
            const refreshed = await refreshLinkAuth(session);
            if (refreshed.status !== 'consented') {
              throw caught;
            }
            next = await action(session);
          } else {
            throw caught;
          }
        }
        if (token.current !== current) {
          return next;
        }
        setResult(next);
        setStatus('completed');
        return next;
      } catch (caught) {
        if (token.current !== current) {
          throw caught;
        }
        setResult(undefined);
        setError(asError(caught));
        setStatus('error');
        throw caught;
      } finally {
        if (token.current === current) {
          pending.current = false;
        }
      }
    },
    [retry, session]
  );
  const invoke = useCallback(
    () => invokeWith((ready) => runRef.current(ready)),
    [invokeWith]
  );

  return {
    status,
    result,
    error,
    canRun: enabled && session != null && status !== 'pending',
    invoke,
    invokeWith,
  };
}

/**
 * Preview. Looks up whether the email has a Link account.
 *
 * @beta
 */
export function useHasLinkAccount(options: {
  email: string;
  enabled?: boolean;
  onramp?: OnrampSession | UseOnrampResult;
}): {
  status: LookupStatus;
  hasLinkAccount?: boolean;
  error: Error | null;
  reload: () => Promise<void>;
} {
  const enabled = options.enabled !== false;
  const session = useResolvedSession(options.onramp);
  const lookup = useLookup(enabled, session, options.email, (ready, email) =>
    hasLinkAccount(ready, email)
  );
  return {
    status: lookup.status,
    hasLinkAccount: lookup.status === 'ready' ? lookup.value : undefined,
    error: lookup.error,
    reload: lookup.reload,
  };
}

/**
 * Preview. Authorizes Link with `getAuthIntentId`.
 *
 * @beta
 */
export function useAuthorizeLink(options?: {
  getAuthIntentId?: () => Promise<string>;
  enabled?: boolean;
  onramp?: OnrampSession | UseOnrampResult;
}): {
  status: ActionStatus;
  result?: AuthorizeSuccess;
  error: Error | null;
  canAuthorize: boolean;
  authorize: () => Promise<AuthorizeSuccess>;
} {
  const enabled = options?.enabled !== false;
  const session = useResolvedSession(options?.onramp);
  const mint =
    options?.getAuthIntentId ??
    (session != null ? sessionAuthIntentId(session) : undefined);
  const action = useAction(enabled, session, false, async (ready) => {
    if (mint == null) {
      throw new FailedError(
        'useAuthorizeLink requires getAuthIntentId on the session or the hook.'
      );
    }
    const id = await mint();
    return authorize(ready, id);
  });
  return {
    status: action.status,
    result: action.result,
    error: action.error,
    canAuthorize: action.canRun && mint != null,
    authorize: action.invoke,
  };
}

/**
 * Preview. Authenticates with a Link auth token.
 *
 * @beta
 */
export function useAuthenticateUserWithToken(options: {
  getLinkAuthTokenClientSecret: () => Promise<string>;
  enabled?: boolean;
  onramp?: OnrampSession | UseOnrampResult;
}): {
  status: ActionStatus;
  error: Error | null;
  canAuthenticate: boolean;
  authenticate: () => Promise<void>;
} {
  const enabled = options.enabled !== false;
  const session = useResolvedSession(options.onramp);
  const action = useAction(enabled, session, false, async (ready) => {
    const secret = await options.getLinkAuthTokenClientSecret();
    await authenticateUserWithToken(ready, secret);
  });
  return {
    status: action.status,
    error: action.error,
    canAuthenticate: action.canRun,
    authenticate: async () => {
      await action.invoke();
    },
  };
}

/**
 * Preview. Registers a new Link user.
 *
 * @beta
 */
export function useRegisterLinkUser(options: {
  getLinkUserInfo: () => Promise<LinkUserInfo>;
  enabled?: boolean;
  onramp?: OnrampSession | UseOnrampResult;
}): {
  status: ActionStatus;
  customerId?: string;
  error: Error | null;
  canSubmit: boolean;
  submit: () => Promise<string>;
} {
  const enabled = options.enabled !== false;
  const session = useResolvedSession(options.onramp);
  const action = useAction(enabled, session, false, async (ready) => {
    const info = await options.getLinkUserInfo();
    return registerLinkUser(ready, info);
  });
  return {
    status: action.status,
    customerId: action.status === 'completed' ? action.result : undefined,
    error: action.error,
    canSubmit: action.canRun,
    submit: action.invoke,
  };
}

/**
 * Preview. Updates the Link user's phone number.
 *
 * @beta
 */
export function useUpdatePhoneNumber(options: {
  getPhoneNumber: () => Promise<string>;
  enabled?: boolean;
  retry?: boolean;
  onramp?: OnrampSession | UseOnrampResult;
}): {
  status: ActionStatus;
  error: Error | null;
  canSubmit: boolean;
  submit: () => Promise<void>;
} {
  const enabled = options.enabled !== false;
  const retry = options.retry !== false;
  const session = useResolvedSession(options.onramp);
  const action = useAction(enabled, session, retry, async (ready) => {
    const phone = await options.getPhoneNumber();
    await updatePhoneNumber(ready, phone);
  });
  return {
    status: action.status,
    error: action.error,
    canSubmit: action.canRun,
    submit: async () => {
      await action.invoke();
    },
  };
}

/**
 * Preview. Logs out of Link.
 *
 * @beta
 */
export function useLogOut(options?: {
  onramp?: OnrampSession | UseOnrampResult;
  enabled?: boolean;
}): {
  status: ActionStatus;
  error: Error | null;
  canLogOut: boolean;
  logOut: () => Promise<void>;
} {
  const enabled = options?.enabled !== false;
  const session = useResolvedSession(options?.onramp);
  const action = useAction(enabled, session, false, (ready) => logOut(ready));
  return {
    status: action.status,
    error: action.error,
    canLogOut: action.canRun,
    logOut: async () => {
      await action.invoke();
    },
  };
}

/**
 * Preview. Attaches KYC fields to the current Link user.
 *
 * @beta
 */
export function useAttachKycInfo(options: {
  getKycInfo: () => Promise<KycInfo>;
  enabled?: boolean;
  retry?: boolean;
  onramp?: OnrampSession | UseOnrampResult;
}): {
  status: ActionStatus;
  error: Error | null;
  canSubmit: boolean;
  submit: () => Promise<void>;
} {
  const enabled = options.enabled !== false;
  const retry = options.retry !== false;
  const session = useResolvedSession(options.onramp);
  const action = useAction(enabled, session, retry, async (ready) => {
    const kycInfo = await options.getKycInfo();
    await attachKycInfo(ready, kycInfo);
  });
  return {
    status: action.status,
    error: action.error,
    canSubmit: action.canRun,
    submit: async () => {
      await action.invoke();
    },
  };
}

function wrapKycResult(
  result: PresentKycInfoVerificationResult,
  update: (address: Address) => Promise<PresentKycInfoVerificationResult>
): PresentKycInfoVerificationResult {
  if (result.status !== 'updateAddress') {
    return result;
  }
  return {
    status: 'updateAddress',
    updateAddress: async (address) =>
      wrapKycResult(await update(address), update),
  };
}

/**
 * Preview. Presents UI to verify KYC information.
 *
 * @beta
 */
export function usePresentKycInfoVerification(options?: {
  enabled?: boolean;
  retry?: boolean;
  onramp?: OnrampSession | UseOnrampResult;
}): {
  status: ActionStatus;
  result?: PresentKycInfoVerificationResult;
  error: Error | null;
  canPresent: boolean;
  present: () => Promise<PresentKycInfoVerificationResult>;
} {
  const enabled = options?.enabled !== false;
  const retry = options?.retry !== false;
  const session = useResolvedSession(options?.onramp);
  const action = useAction(enabled, session, retry, presentKycInfoVerification);
  const update = async (address: Address) =>
    action.invokeWith((ready) =>
      presentKycInfoVerificationAddress(ready, address)
    );
  return {
    status: action.status,
    result:
      action.status === 'completed' && action.result != null
        ? wrapKycResult(action.result, update)
        : undefined,
    error: action.error,
    canPresent: action.canRun,
    present: async () => wrapKycResult(await action.invoke(), update),
  };
}

/**
 * Preview. Presents UI for the user to accept attestation.
 *
 * @beta
 */
export function usePresentUserAttestation(options?: {
  enabled?: boolean;
  retry?: boolean;
  onramp?: OnrampSession | UseOnrampResult;
}): {
  status: ActionStatus;
  error: Error | null;
  canPresent: boolean;
  present: () => Promise<void>;
} {
  const enabled = options?.enabled !== false;
  const retry = options?.retry !== false;
  const session = useResolvedSession(options?.onramp);
  const action = useAction(enabled, session, retry, (ready) =>
    presentUserAttestation(ready)
  );
  return {
    status: action.status,
    error: action.error,
    canPresent: action.canRun,
    present: async () => {
      await action.invoke();
    },
  };
}

/**
 * Preview. Launches document verification.
 *
 * @beta
 */
export function useVerifyIdentity(options?: {
  enabled?: boolean;
  retry?: boolean;
  onramp?: OnrampSession | UseOnrampResult;
}): {
  status: ActionStatus;
  error: Error | null;
  canPresent: boolean;
  present: () => Promise<void>;
} {
  const enabled = options?.enabled !== false;
  const retry = options?.retry !== false;
  const session = useResolvedSession(options?.onramp);
  const action = useAction(enabled, session, retry, (ready) =>
    verifyIdentity(ready)
  );
  return {
    status: action.status,
    error: action.error,
    canPresent: action.canRun,
    present: async () => {
      await action.invoke();
    },
  };
}

/**
 * Preview. Loads missing compliance identifier requirements.
 *
 * @beta
 */
export function useRetrieveMissingIdentifiers(options?: {
  enabled?: boolean;
  retry?: boolean;
  onramp?: OnrampSession | UseOnrampResult;
}): {
  status: LookupStatus;
  requirements?: ComplianceIdentifierRequirements;
  error: Error | null;
  canLoad: boolean;
  load: () => Promise<ComplianceIdentifierRequirements>;
  reload: () => Promise<void>;
} {
  const enabled = options?.enabled !== false;
  const retry = options?.retry !== false;
  const session = useResolvedSession(options?.onramp);
  const lookup = useLookup(
    enabled,
    session,
    'missing-identifiers',
    (ready) => retrieveMissingIdentifiers(ready),
    retry
  );
  return {
    status: lookup.status,
    requirements: lookup.status === 'ready' ? lookup.value : undefined,
    error: lookup.error,
    canLoad: session != null && lookup.status !== 'loading',
    load: async () => {
      const next = await lookup.load();
      if (next == null) {
        throw new FailedError(NOT_READY);
      }
      return next;
    },
    reload: async () => {
      await lookup.load().catch(() => undefined);
    },
  };
}

/**
 * Preview. Submits compliance identifiers.
 *
 * @beta
 */
export function useSubmitIdentifiers(options: {
  getIdentifiers: () => Promise<ComplianceIdentifier[]>;
  enabled?: boolean;
  retry?: boolean;
  onramp?: OnrampSession | UseOnrampResult;
}): {
  status: ActionStatus;
  result?: SubmitIdentifiersSuccess;
  error: Error | null;
  canSubmit: boolean;
  submit: () => Promise<SubmitIdentifiersSuccess>;
} {
  const enabled = options.enabled !== false;
  const retry = options.retry !== false;
  const session = useResolvedSession(options.onramp);
  const action = useAction(enabled, session, retry, async (ready) => {
    const identifiers = await options.getIdentifiers();
    return submitIdentifiers(ready, identifiers);
  });
  return {
    status: action.status,
    result: action.result,
    error: action.error,
    canSubmit: action.canRun,
    submit: action.invoke,
  };
}

/**
 * Preview. Collects additional KYC documents and questionnaire answers.
 *
 * @beta
 */
export function useFulfillKycRequirements(options?: {
  enabled?: boolean;
  retry?: boolean;
  onramp?: OnrampSession | UseOnrampResult;
}): {
  status: ActionStatus;
  result?: FulfillKycRequirementsSuccess;
  error: Error | null;
  canPresent: boolean;
  present: () => Promise<FulfillKycRequirementsSuccess>;
} {
  const enabled = options?.enabled !== false;
  const retry = options?.retry !== false;
  const session = useResolvedSession(options?.onramp);
  const action = useAction(enabled, session, retry, (ready) =>
    fulfillKycRequirements(ready)
  );
  return {
    status: action.status,
    result: action.result,
    error: action.error,
    canPresent: action.canRun,
    present: action.invoke,
  };
}

/**
 * Preview. Presents transaction terms when acceptance is required.
 *
 * @beta
 */
export function usePresentTermsAndConditionsIfNeeded(options?: {
  enabled?: boolean;
  retry?: boolean;
  onramp?: OnrampSession | UseOnrampResult;
}): {
  status: ActionStatus;
  result?: PartnerTermsSuccess;
  error: Error | null;
  canPresent: boolean;
  present: () => Promise<PartnerTermsSuccess>;
} {
  const enabled = options?.enabled !== false;
  const retry = options?.retry !== false;
  const session = useResolvedSession(options?.onramp);
  const action = useAction(enabled, session, retry, (ready) =>
    presentTermsAndConditionsIfNeeded(ready)
  );
  return {
    status: action.status,
    result: action.result,
    error: action.error,
    canPresent: action.canRun,
    present: action.invoke,
  };
}

/**
 * Preview. Presents partner terms of service when acceptance is required.
 *
 * @beta
 */
export function usePresentTermsOfServiceIfNeeded(options?: {
  enabled?: boolean;
  retry?: boolean;
  onramp?: OnrampSession | UseOnrampResult;
}): {
  status: ActionStatus;
  result?: PartnerTermsSuccess;
  error: Error | null;
  canPresent: boolean;
  present: () => Promise<PartnerTermsSuccess>;
} {
  const enabled = options?.enabled !== false;
  const retry = options?.retry !== false;
  const session = useResolvedSession(options?.onramp);
  const action = useAction(enabled, session, retry, (ready) =>
    presentTermsOfServiceIfNeeded(ready)
  );
  return {
    status: action.status,
    result: action.result,
    error: action.error,
    canPresent: action.canRun,
    present: action.invoke,
  };
}

/**
 * Preview. Registers a crypto wallet address.
 *
 * @beta
 */
export function useRegisterWalletAddress(options: {
  getWallet: () => Promise<RegisterWalletAddressParams>;
  enabled?: boolean;
  retry?: boolean;
  onramp?: OnrampSession | UseOnrampResult;
}): {
  status: ActionStatus;
  error: Error | null;
  canSubmit: boolean;
  submit: () => Promise<void>;
} {
  const enabled = options.enabled !== false;
  const retry = options.retry !== false;
  const session = useResolvedSession(options.onramp);
  const action = useAction(enabled, session, retry, async (ready) => {
    const wallet = await options.getWallet();
    await registerWalletAddress(ready, wallet);
  });
  return {
    status: action.status,
    error: action.error,
    canSubmit: action.canRun,
    submit: async () => {
      await action.invoke();
    },
  };
}

/**
 * Preview. Deletes a crypto wallet address.
 *
 * @beta
 */
export function useDeleteWalletAddress(options: {
  getWalletId: () => Promise<string>;
  enabled?: boolean;
  retry?: boolean;
  onramp?: OnrampSession | UseOnrampResult;
}): {
  status: ActionStatus;
  error: Error | null;
  canSubmit: boolean;
  submit: () => Promise<void>;
} {
  const enabled = options.enabled !== false;
  const retry = options.retry !== false;
  const session = useResolvedSession(options.onramp);
  const action = useAction(enabled, session, retry, async (ready) => {
    const walletId = await options.getWalletId();
    await deleteWalletAddress(ready, walletId);
  });
  return {
    status: action.status,
    error: action.error,
    canSubmit: action.canRun,
    submit: async () => {
      await action.invoke();
    },
  };
}

/**
 * Preview. Creates a wallet ownership challenge.
 *
 * @beta
 */
export function useGetWalletOwnershipChallenge(options: {
  getWallet: () => Promise<RegisterWalletAddressParams>;
  enabled?: boolean;
  retry?: boolean;
  onramp?: OnrampSession | UseOnrampResult;
}): {
  status: ActionStatus;
  result?: WalletOwnershipChallenge;
  error: Error | null;
  canSubmit: boolean;
  submit: () => Promise<WalletOwnershipChallenge>;
} {
  const enabled = options.enabled !== false;
  const retry = options.retry !== false;
  const session = useResolvedSession(options.onramp);
  const action = useAction(enabled, session, retry, async (ready) => {
    const wallet = await options.getWallet();
    return getWalletOwnershipChallenge(ready, wallet);
  });
  return {
    status: action.status,
    result: action.result,
    error: action.error,
    canSubmit: action.canRun,
    submit: action.invoke,
  };
}

/**
 * Preview. Submits a wallet ownership signature.
 *
 * @beta
 */
export function useSubmitWalletOwnershipSignature(options: {
  getSignature: () => Promise<{ challengeId: string; signature: string }>;
  enabled?: boolean;
  retry?: boolean;
  onramp?: OnrampSession | UseOnrampResult;
}): {
  status: ActionStatus;
  result?: CryptoConsumerWallet;
  error: Error | null;
  canSubmit: boolean;
  submit: () => Promise<CryptoConsumerWallet>;
} {
  const enabled = options.enabled !== false;
  const retry = options.retry !== false;
  const session = useResolvedSession(options.onramp);
  const action = useAction(enabled, session, retry, async (ready) => {
    const payload = await options.getSignature();
    return submitWalletOwnershipSignature(
      ready,
      payload.challengeId,
      payload.signature
    );
  });
  return {
    status: action.status,
    result: action.result,
    error: action.error,
    canSubmit: action.canRun,
    submit: action.invoke,
  };
}

type CollectPaymentMethodHookOptions = {
  enabled?: boolean;
  onramp?: OnrampSession | UseOnrampResult;
} & (
  | {
      paymentMethod: 'Card' | 'BankAccount' | 'CardAndBankAccount';
    }
  | {
      paymentMethod: 'PlatformPay' | 'SamsungPay';
      platformPayParams: OnrampPlatformPayParams;
    }
);

/**
 * Preview. Collects or selects a payment method.
 *
 * @beta
 */
export function useCollectPaymentMethod(
  options: CollectPaymentMethodHookOptions
): {
  status: ActionStatus;
  displayData?: PaymentMethodDisplayData;
  kycInfo?: KycInfo;
  error: Error | null;
  canCollect: boolean;
  collect: () => Promise<CollectPaymentMethodSuccess>;
  createCryptoPaymentToken: () => Promise<string>;
} {
  const enabled = options.enabled !== false;
  const session = useResolvedSession(options.onramp);
  const action = useAction(enabled, session, false, async (ready) => {
    if (
      options.paymentMethod === 'PlatformPay' ||
      options.paymentMethod === 'SamsungPay'
    ) {
      return collectPaymentMethod(
        ready,
        options.paymentMethod,
        options.platformPayParams
      );
    }
    return collectPaymentMethod(ready, options.paymentMethod);
  });
  return {
    status: action.status,
    displayData:
      action.status === 'completed' ? action.result?.displayData : undefined,
    kycInfo: action.status === 'completed' ? action.result?.kycInfo : undefined,
    error: action.error,
    canCollect: action.canRun,
    collect: action.invoke,
    createCryptoPaymentToken: async () => {
      if (session == null) {
        throw new FailedError(NOT_READY);
      }
      return createCryptoPaymentToken(session);
    },
  };
}

/**
 * Preview. Runs checkout for an onramp session.
 *
 * @beta
 */
export function useCheckout(options: {
  getSessionId: () => Promise<string>;
  getCheckoutClientSecret: (sessionId: string) => Promise<string>;
  enabled?: boolean;
  onramp?: OnrampSession | UseOnrampResult;
}): {
  status: ActionStatus;
  error: Error | null;
  canPresent: boolean;
  present: () => Promise<void>;
} {
  const enabled = options.enabled !== false;
  const session = useResolvedSession(options.onramp);
  const action = useAction(enabled, session, false, async (ready) => {
    const sessionId = await options.getSessionId();
    await performCheckout(ready, sessionId, options.getCheckoutClientSecret);
  });
  return {
    status: action.status,
    error: action.error,
    canPresent: action.canRun,
    present: async () => {
      await action.invoke();
    },
  };
}

/**
 * Preview. Checks whether Samsung Pay is ready for Onramp.
 *
 * @beta
 */
export function useIsSamsungPaySupported(options?: {
  enabled?: boolean;
  onramp?: OnrampSession | UseOnrampResult;
}): {
  status: LookupStatus;
  isSamsungPaySupported?: boolean;
  error: Error | null;
  reload: () => Promise<void>;
} {
  const enabled = options?.enabled !== false;
  const session = useResolvedSession(options?.onramp);
  const lookup = useLookup(enabled, session, 'samsung-pay', (ready) =>
    isSamsungPaySupported(ready)
  );
  return {
    status: lookup.status,
    isSamsungPaySupported: lookup.status === 'ready' ? lookup.value : undefined,
    error: lookup.error,
    reload: lookup.reload,
  };
}

/**
 * Preview. Looks up display data for a crypto payment token.
 *
 * @beta
 */
export function useGetCryptoTokenDisplayData(options: {
  token: CryptoPaymentToken;
  enabled?: boolean;
  onramp?: OnrampSession | UseOnrampResult;
}): {
  status: LookupStatus;
  displayData?: PaymentMethodDisplayData;
  error: Error | null;
  reload: () => Promise<void>;
} {
  const enabled = options.enabled !== false;
  const session = useResolvedSession(options.onramp);
  const lookupKey = JSON.stringify(options.token);
  const lookup = useLookup(enabled, session, lookupKey, (ready) =>
    getCryptoTokenDisplayData(ready, options.token)
  );
  return {
    status: lookup.status,
    displayData: lookup.status === 'ready' ? lookup.value : undefined,
    error: lookup.error,
    reload: lookup.reload,
  };
}
