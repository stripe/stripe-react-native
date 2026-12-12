import { FailedError } from '@stripe/react-native-core';
import { callNative, type NativeResult, type OnrampNative } from './native';
import { sessionInternals } from './session';
import type {
  Address,
  ComplianceIdentifier,
  ComplianceIdentifierRequirements,
  FulfillKycRequirementsSuccess,
  KycInfo,
  OnrampSession,
  PartnerTermsSuccess,
  PresentKycInfoVerificationResult,
  SubmitIdentifiersSuccess,
} from './types';

const KYC_REQUIREMENTS_STATUS: Record<
  string,
  FulfillKycRequirementsSuccess['status']
> = {
  Submitted: 'submitted',
  PendingVerification: 'pendingVerification',
  NotRequired: 'notRequired',
};

const PARTNER_TERMS_STATUS: Record<string, PartnerTermsSuccess['status']> = {
  Accepted: 'accepted',
  NotRequired: 'notRequired',
};

function mappedStatus<T>(
  statuses: Record<string, T>,
  status: unknown,
  name: string
): T {
  const mapped = statuses[String(status)];
  if (mapped === undefined) {
    throw new FailedError(`Unexpected ${name} status: ${String(status)}`);
  }
  return mapped;
}

function requirementsFrom(
  result: NativeResult
): ComplianceIdentifierRequirements {
  return {
    identifiers: (result.identifiers ??
      []) as ComplianceIdentifierRequirements['identifiers'],
    alternatives: (result.alternatives ??
      []) as ComplianceIdentifierRequirements['alternatives'],
    carfTinRequired: result.carfTinRequired === true,
  };
}

/** Preview. Attaches KYC fields to the authenticated Link user. */
export async function attachKycInfo(
  onramp: OnrampSession,
  kycInfo: KycInfo
): Promise<void> {
  const { native } = sessionInternals(onramp);
  await callNative(() => native.attachKycInfo({ ...kycInfo }));
}

async function presentVerification(
  onramp: OnrampSession,
  address: Address | null
): Promise<PresentKycInfoVerificationResult> {
  const { native } = sessionInternals(onramp);
  const result = await callNative(() =>
    native.presentKycInfoVerification(address == null ? null : { ...address })
  );
  if (result.status === 'Confirmed') {
    return { status: 'confirmed' };
  }
  if (result.status === 'UpdateAddress') {
    return {
      status: 'updateAddress',
      updateAddress: (updated: Address) => presentVerification(onramp, updated),
    };
  }
  throw new FailedError(
    `Unexpected KYC verification status: ${String(result.status)}`
  );
}

/**
 * Preview. Presents KYC verification. Resolves `confirmed`, or
 * `updateAddress` with a function that presents it again with a corrected
 * address. Cancel and failure throw.
 */
export function presentKycInfoVerification(
  onramp: OnrampSession
): Promise<PresentKycInfoVerificationResult> {
  return presentVerification(onramp, null);
}

/** Preview. Presents user attestation. Cancel and failure throw. */
export async function presentUserAttestation(
  onramp: OnrampSession
): Promise<void> {
  const { native } = sessionInternals(onramp);
  await callNative(() => native.presentUserAttestation());
}

/**
 * Preview. Collects additional KYC documents and questionnaire answers when
 * the Link user needs them. Cancel and failure throw.
 */
export async function fulfillKycRequirements(
  onramp: OnrampSession
): Promise<FulfillKycRequirementsSuccess> {
  const { native } = sessionInternals(onramp);
  const result = await callNative(() => native.fulfillKycRequirements());
  return {
    status: mappedStatus(
      KYC_REQUIREMENTS_STATUS,
      result.status,
      'KYC requirements'
    ),
  };
}

async function presentTerms(
  onramp: OnrampSession,
  present: (native: OnrampNative) => Promise<NativeResult>
): Promise<PartnerTermsSuccess> {
  const { native } = sessionInternals(onramp);
  const result = await callNative(() => present(native));
  return {
    status: mappedStatus(PARTNER_TERMS_STATUS, result.status, 'partner terms'),
  };
}

/**
 * Preview. Presents transaction terms when acceptance is required. Call
 * before checkout. Cancel and failure throw.
 */
export function presentTermsAndConditionsIfNeeded(
  onramp: OnrampSession
): Promise<PartnerTermsSuccess> {
  return presentTerms(onramp, (native) =>
    native.presentTermsAndConditionsIfNeeded()
  );
}

/**
 * Preview. Presents partner terms of service when acceptance is required.
 * Call during onboarding after Link authentication. Cancel and failure throw.
 */
export function presentTermsOfServiceIfNeeded(
  onramp: OnrampSession
): Promise<PartnerTermsSuccess> {
  return presentTerms(onramp, (native) =>
    native.presentTermsOfServiceIfNeeded()
  );
}

/** Preview. Launches identity document verification. */
export async function verifyIdentity(onramp: OnrampSession): Promise<void> {
  const { native } = sessionInternals(onramp);
  await callNative(() => native.verifyIdentity());
}

/** Preview. Retrieves missing MiCA or CRS/CARF compliance identifiers. */
export async function retrieveMissingIdentifiers(
  onramp: OnrampSession
): Promise<ComplianceIdentifierRequirements> {
  const { native } = sessionInternals(onramp);
  return requirementsFrom(
    await callNative(() => native.retrieveMissingIdentifiers())
  );
}

/** Preview. Submits compliance identifiers for the Link user. */
export async function submitIdentifiers(
  onramp: OnrampSession,
  identifiers: ComplianceIdentifier[]
): Promise<SubmitIdentifiersSuccess> {
  const { native } = sessionInternals(onramp);
  const result = await callNative(() =>
    native.submitIdentifiers(
      identifiers.map((identifier) => ({ ...identifier }))
    )
  );
  return {
    ...requirementsFrom(result),
    completed: result.completed === true,
    invalidIdentifiers: (result.invalidIdentifiers ??
      []) as SubmitIdentifiersSuccess['invalidIdentifiers'],
  };
}
