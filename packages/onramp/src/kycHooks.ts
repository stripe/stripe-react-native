import { useCallback } from 'react';
import {
  attachKycInfo,
  fulfillKycRequirements,
  presentKycInfoVerification,
  presentTermsAndConditionsIfNeeded,
  presentTermsOfServiceIfNeeded,
  presentUserAttestation,
  retrieveMissingIdentifiers,
  submitIdentifiers,
  verifyIdentity,
} from './kyc';
import { useOnrampAction, useOnrampProbe } from './hookCore';
import { useLatest } from './useLatest';
import type {
  Address,
  ComplianceIdentifier,
  ComplianceIdentifierRequirements,
  FulfillKycRequirementsSuccess,
  KycInfo,
  OnrampActionStatus,
  OnrampProbeStatus,
  OnrampRetryHookOptions,
  OnrampSession,
  PartnerTermsSuccess,
  PresentKycInfoVerificationResult,
  SubmitIdentifiersSuccess,
} from './types';

type ActionResult = {
  status: OnrampActionStatus;
  error: Error | null;
};

/** Preview. Attaches KYC fields. Retries once after an auth error. */
export function useAttachKycInfo(
  options: OnrampRetryHookOptions & { getKycInfo: () => Promise<KycInfo> }
): ActionResult & { canSubmit: boolean; submit: () => Promise<void> } {
  const latest = useLatest(options);
  const action = useOnrampAction<void>({
    name: 'useAttachKycInfo',
    onramp: options.onramp,
    enabled: options.enabled,
    retry: options.retry !== false,
  });
  const { execute } = action;
  const submit = useCallback(
    () =>
      execute(async (session) =>
        attachKycInfo(session, await latest.current.getKycInfo())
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
 * Preview. Presents KYC verification. When `result.status` is
 * `updateAddress`, `result.updateAddress` updates this hook's status too.
 * Retries once after an auth error.
 */
export function usePresentKycInfoVerification(
  options: OnrampRetryHookOptions = {}
): ActionResult & {
  result: PresentKycInfoVerificationResult | undefined;
  canPresent: boolean;
  present: () => Promise<PresentKycInfoVerificationResult>;
} {
  const action = useOnrampAction<PresentKycInfoVerificationResult>({
    name: 'usePresentKycInfoVerification',
    onramp: options.onramp,
    enabled: options.enabled,
    retry: options.retry !== false,
  });
  const { execute } = action;
  const present = useCallback(() => {
    const track = (
      result: PresentKycInfoVerificationResult
    ): PresentKycInfoVerificationResult => {
      if (result.status === 'confirmed') {
        return result;
      }
      return {
        status: 'updateAddress',
        updateAddress: (address: Address) =>
          execute(async () => track(await result.updateAddress(address))),
      };
    };
    return execute(async (session) =>
      track(await presentKycInfoVerification(session))
    );
  }, [execute]);
  return {
    status: action.status,
    result: action.result,
    error: action.error,
    canPresent: action.can,
    present,
  };
}

function usePresentAction(
  name: string,
  options: OnrampRetryHookOptions,
  run: typeof verifyIdentity
): ActionResult & { canPresent: boolean; present: () => Promise<void> } {
  const action = useOnrampAction<void>({
    name,
    onramp: options.onramp,
    enabled: options.enabled,
    retry: options.retry !== false,
  });
  const { execute } = action;
  const present = useCallback(() => execute(run), [execute, run]);
  return {
    status: action.status,
    error: action.error,
    canPresent: action.can,
    present,
  };
}

/** Preview. Presents user attestation. Retries once after an auth error. */
export function usePresentUserAttestation(
  options: OnrampRetryHookOptions = {}
): ActionResult & { canPresent: boolean; present: () => Promise<void> } {
  return usePresentAction(
    'usePresentUserAttestation',
    options,
    presentUserAttestation
  );
}

/** Preview. Launches identity verification. Retries once after an auth error. */
export function useVerifyIdentity(
  options: OnrampRetryHookOptions = {}
): ActionResult & { canPresent: boolean; present: () => Promise<void> } {
  return usePresentAction('useVerifyIdentity', options, verifyIdentity);
}

type PresentResult<T> = ActionResult & {
  result: T | undefined;
  canPresent: boolean;
  present: () => Promise<T>;
};

function usePresentResultAction<T>(
  name: string,
  options: OnrampRetryHookOptions,
  run: (onramp: OnrampSession) => Promise<T>
): PresentResult<T> {
  const action = useOnrampAction<T>({
    name,
    onramp: options.onramp,
    enabled: options.enabled,
    retry: options.retry !== false,
  });
  const { execute } = action;
  const present = useCallback(() => execute(run), [execute, run]);
  return {
    status: action.status,
    result: action.result,
    error: action.error,
    canPresent: action.can,
    present,
  };
}

/**
 * Preview. Collects additional KYC documents and questionnaire answers.
 * Retries once after an auth error.
 */
export function useFulfillKycRequirements(
  options: OnrampRetryHookOptions = {}
): PresentResult<FulfillKycRequirementsSuccess> {
  return usePresentResultAction(
    'useFulfillKycRequirements',
    options,
    fulfillKycRequirements
  );
}

/**
 * Preview. Presents transaction terms when acceptance is required. Retries
 * once after an auth error.
 */
export function usePresentTermsAndConditionsIfNeeded(
  options: OnrampRetryHookOptions = {}
): PresentResult<PartnerTermsSuccess> {
  return usePresentResultAction(
    'usePresentTermsAndConditionsIfNeeded',
    options,
    presentTermsAndConditionsIfNeeded
  );
}

/**
 * Preview. Presents partner terms of service when acceptance is required.
 * Retries once after an auth error.
 */
export function usePresentTermsOfServiceIfNeeded(
  options: OnrampRetryHookOptions = {}
): PresentResult<PartnerTermsSuccess> {
  return usePresentResultAction(
    'usePresentTermsOfServiceIfNeeded',
    options,
    presentTermsOfServiceIfNeeded
  );
}

/**
 * Preview. Retrieves missing compliance identifiers. Loads when the session
 * is ready unless `enabled` is `false`; `load()` works either way. Retries
 * once after an auth error.
 */
export function useRetrieveMissingIdentifiers(
  options: OnrampRetryHookOptions = {}
): {
  status: OnrampProbeStatus;
  requirements: ComplianceIdentifierRequirements | undefined;
  error: Error | null;
  canLoad: boolean;
  load: () => Promise<ComplianceIdentifierRequirements>;
  reload: () => Promise<void>;
} {
  const probe = useOnrampProbe(
    {
      name: 'useRetrieveMissingIdentifiers',
      onramp: options.onramp,
      autoLoad: options.enabled !== false,
      manual: true,
      retry: options.retry !== false,
    },
    retrieveMissingIdentifiers
  );
  const { load } = probe;
  const reload = useCallback(() => load().then(() => undefined), [load]);
  return {
    status: probe.status,
    requirements: probe.value,
    error: probe.error,
    canLoad: probe.canLoad,
    load,
    reload,
  };
}

/** Preview. Submits compliance identifiers. Retries once after an auth error. */
export function useSubmitIdentifiers(
  options: OnrampRetryHookOptions & {
    getIdentifiers: () => Promise<ComplianceIdentifier[]>;
  }
): ActionResult & {
  result: SubmitIdentifiersSuccess | undefined;
  canSubmit: boolean;
  submit: () => Promise<SubmitIdentifiersSuccess>;
} {
  const latest = useLatest(options);
  const action = useOnrampAction<SubmitIdentifiersSuccess>({
    name: 'useSubmitIdentifiers',
    onramp: options.onramp,
    enabled: options.enabled,
    retry: options.retry !== false,
  });
  const { execute } = action;
  const submit = useCallback(
    () =>
      execute(async (session) =>
        submitIdentifiers(session, await latest.current.getIdentifiers())
      ),
    [execute, latest]
  );
  return {
    status: action.status,
    result: action.result,
    error: action.error,
    canSubmit: action.can,
    submit,
  };
}
