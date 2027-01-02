import {
  FailedError,
  resolveClientArgs,
  stripeErrorFromNative,
  type StripeClient,
} from '@stripe/react-native-core';
import { nativeOnramp } from './native';
import type {
  Address,
  AuthorizeSuccess,
  ComplianceIdentifier,
  ComplianceIdentifierAlternativeGroup,
  ComplianceIdentifierRequirement,
  ComplianceIdentifierRequirements,
  CreateOnrampOptions,
  FulfillKycRequirementsSuccess,
  KycInfo,
  LinkUserInfo,
  OnrampSession,
  PartnerTermsSuccess,
  PresentKycInfoVerificationResult,
  SubmitIdentifiersSuccess,
} from './types';

const DESTROYED = 'This Onramp session was destroyed.';
const MISSING_CLIENT = 'A StripeClient is required.';
const CREATING = 'An Onramp session is already being created.';
const MISSING_AUTH_INTENT =
  'refreshLinkAuth requires getAuthIntentId on the Onramp session.';
const DENIED = 'Link authorization was denied.';

type LiveSession = OnrampSession & {
  destroyed: boolean;
  getAuthIntentId?: () => Promise<string>;
};

let live: LiveSession | null = null;
let creating = false;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function throwNative(result: unknown): void {
  if (isRecord(result) && result.error != null) {
    throw stripeErrorFromNative(result);
  }
}

function requireLive(session: OnrampSession): LiveSession {
  const current = session as LiveSession;
  if (current.destroyed || live !== current) {
    throw new FailedError(DESTROYED);
  }
  return current;
}

function nativeConfig(options: CreateOnrampOptions): Record<string, unknown> {
  return {
    merchantDisplayName: options.merchantDisplayName,
    appearance: options.appearance,
    cryptoCustomerId: options.cryptoCustomerId,
    countryHint: options.countryHint,
    linkCardBrandAcceptance: options.linkCardBrandAcceptance,
    googlePayCardBrandAcceptance: options.googlePayCardBrandAcceptance,
    googlePay: options.googlePay,
    samsungPay: options.samsungPay,
  };
}

function markDestroyed(session: LiveSession): void {
  session.destroyed = true;
  (session as { status: 'ready' | 'destroyed' }).status = 'destroyed';
  if (live === session) {
    live = null;
  }
}

/**
 * Preview. Creates an Onramp session on the client passed in and returns a
 * handle. The call does not install that client. One session is live: creating
 * another ends the previous one. A second `createOnramp` while one is being
 * created throws. On iOS the coordinator uses that client's `STPAPIClient`.
 * On Android it uses that client's publishable key. Android fails with
 * `stripeErrorCode: 'client_mismatch'` when the client has a `stripeAccountId`,
 * because the native configuration takes a key and no account. This API is in
 * preview and may change without notice.
 *
 * @param client Stripe client instance.
 * @param options Onramp configuration.
 * @returns The live Onramp session.
 * @throws {StripeError} If the client is missing or configuration fails.
 * @beta
 */
export async function createOnramp(
  client: StripeClient,
  options: CreateOnrampOptions
): Promise<OnrampSession> {
  if ((client as StripeClient | null) == null) {
    throw new FailedError(MISSING_CLIENT);
  }
  if (creating) {
    throw new FailedError(CREATING);
  }
  creating = true;
  try {
    if (live) {
      const previous = live;
      markDestroyed(previous);
      try {
        await nativeOnramp().destroyOnramp();
      } catch {
        // The new configure replaces the native session.
      }
    }
    let result: unknown;
    try {
      result = await nativeOnramp().configureOnramp(
        nativeConfig(options),
        resolveClientArgs(client)
      );
    } catch (error) {
      throw stripeErrorFromNative(error);
    }
    throwNative(result);
    const session: LiveSession = {
      destroyed: false,
      status: 'ready',
      getAuthIntentId: options.getAuthIntentId,
      destroy: async () => {
        const wasLive = live === session;
        markDestroyed(session);
        if (wasLive) {
          await nativeOnramp().destroyOnramp();
        }
      },
    };
    live = session;
    return session;
  } finally {
    creating = false;
  }
}

/**
 * Preview. Whether the email is associated with an existing Link consumer.
 *
 * @beta
 */
export async function hasLinkAccount(
  session: OnrampSession,
  email: string
): Promise<boolean> {
  requireLive(session);
  let result: unknown;
  try {
    result = await nativeOnramp().hasLinkAccount(email);
  } catch (error) {
    throw stripeErrorFromNative(error);
  }
  throwNative(result);
  if (isRecord(result) && typeof result.hasLinkAccount === 'boolean') {
    return result.hasLinkAccount;
  }
  throw stripeErrorFromNative(result);
}

/**
 * Preview. Authorizes a Link auth intent. `denied` is a successful result.
 * Cancel and API failure throw.
 *
 * @beta
 */
export async function authorize(
  session: OnrampSession,
  linkAuthIntentId: string
): Promise<AuthorizeSuccess> {
  requireLive(session);
  let result: unknown;
  try {
    result = await nativeOnramp().onrampAuthorize(linkAuthIntentId);
  } catch (error) {
    throw stripeErrorFromNative(error);
  }
  throwNative(result);
  if (isRecord(result) && result.status === 'Denied') {
    return { status: 'denied' };
  }
  if (
    isRecord(result) &&
    result.status === 'Consented' &&
    typeof result.customerId === 'string'
  ) {
    return { status: 'consented', customerId: result.customerId };
  }
  throw stripeErrorFromNative(result);
}

/**
 * Preview. Mints a fresh Link auth intent, then authorizes.
 *
 * @beta
 */
export async function refreshLinkAuth(
  session: OnrampSession
): Promise<AuthorizeSuccess> {
  const current = requireLive(session);
  if (current.getAuthIntentId == null) {
    throw new FailedError(MISSING_AUTH_INTENT);
  }
  const linkAuthIntentId = await current.getAuthIntentId();
  return authorize(session, linkAuthIntentId);
}

/**
 * Preview. Runs `fn`. On an auth error, refreshes Link auth once and runs
 * `fn` once more. A denied refresh throws.
 *
 * @beta
 */
export async function withLinkAuthRetry<T>(
  session: OnrampSession,
  fn: () => Promise<T>
): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (!isAuthError(error)) {
      throw error;
    }
    const refreshed = await refreshLinkAuth(session);
    if (refreshed.status === 'denied') {
      throw new FailedError(DENIED);
    }
    return fn();
  }
}

/**
 * Preview. Silent auth with a one-time Link auth token. On iOS this call
 * uses the installed client, so a session created with another client fails
 * with `stripeErrorCode: 'client_mismatch'`.
 *
 * @beta
 */
export async function authenticateUserWithToken(
  session: OnrampSession,
  linkAuthTokenClientSecret: string
): Promise<void> {
  requireLive(session);
  let result: unknown;
  try {
    result = await nativeOnramp().authenticateUserWithToken(
      linkAuthTokenClientSecret
    );
  } catch (error) {
    throw stripeErrorFromNative(error);
  }
  throwNative(result);
}

/**
 * Preview. Registers a new Link user and returns the crypto customer id.
 *
 * @beta
 */
export async function registerLinkUser(
  session: OnrampSession,
  info: LinkUserInfo
): Promise<string> {
  requireLive(session);
  let result: unknown;
  try {
    result = await nativeOnramp().registerLinkUser(info);
  } catch (error) {
    throw stripeErrorFromNative(error);
  }
  throwNative(result);
  if (isRecord(result) && typeof result.customerId === 'string') {
    return result.customerId;
  }
  throw stripeErrorFromNative(result);
}

/**
 * Preview. Updates the Link user's phone number.
 *
 * @beta
 */
export async function updatePhoneNumber(
  session: OnrampSession,
  phone: string
): Promise<void> {
  requireLive(session);
  let result: unknown;
  try {
    result = await nativeOnramp().updatePhoneNumber(phone);
  } catch (error) {
    throw stripeErrorFromNative(error);
  }
  throwNative(result);
}

/**
 * Preview. Logs out of the Link account on the session.
 *
 * @beta
 */
export async function logOut(session: OnrampSession): Promise<void> {
  requireLive(session);
  let result: unknown;
  try {
    result = await nativeOnramp().logout();
  } catch (error) {
    throw stripeErrorFromNative(error);
  }
  throwNative(result);
}

/**
 * Preview. Whether a thrown error needs Link re-authentication.
 *
 * @beta
 */
export function isAuthError(error: unknown): boolean {
  if (error == null || typeof error !== 'object') {
    return false;
  }
  const record = error as {
    stripeErrorCode?: unknown;
    apiErrorCode?: unknown;
  };
  const code =
    typeof record.stripeErrorCode === 'string'
      ? record.stripeErrorCode
      : typeof record.apiErrorCode === 'string'
        ? record.apiErrorCode
        : undefined;
  return (
    code === 'consumer_session_credentials_invalid' ||
    code === 'consumer_session_expired'
  );
}

/** @internal */
export function sessionAuthIntentId(
  session: OnrampSession
): (() => Promise<string>) | undefined {
  return (session as LiveSession).getAuthIntentId;
}

async function nativeCall(run: () => Promise<unknown>): Promise<unknown> {
  let result: unknown;
  try {
    result = await run();
  } catch (error) {
    throw stripeErrorFromNative(error);
  }
  throwNative(result);
  return result;
}

function asStringArray(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    return null;
  }
  return value as string[];
}

function asRequirements(
  result: unknown
): ComplianceIdentifierRequirements | null {
  if (!isRecord(result)) {
    return null;
  }
  if (
    !Array.isArray(result.identifiers) ||
    !Array.isArray(result.alternatives)
  ) {
    return null;
  }
  if (typeof result.carfTinRequired !== 'boolean') {
    return null;
  }
  const identifiers: ComplianceIdentifierRequirement[] = [];
  for (const item of result.identifiers) {
    if (
      !isRecord(item) ||
      typeof item.type !== 'string' ||
      (item.regulation !== 'eu_carf' && item.regulation !== 'eu_mica')
    ) {
      return null;
    }
    identifiers.push({ type: item.type, regulation: item.regulation });
  }
  const alternatives: ComplianceIdentifierAlternativeGroup[] = [];
  for (const item of result.alternatives) {
    if (!isRecord(item)) {
      return null;
    }
    const original = asStringArray(item.originalMissingIdentifiers);
    const alternative = asStringArray(item.alternativeMissingIdentifiers);
    if (original == null || alternative == null) {
      return null;
    }
    alternatives.push({
      originalMissingIdentifiers: original,
      alternativeMissingIdentifiers: alternative,
    });
  }
  return {
    identifiers,
    alternatives,
    carfTinRequired: result.carfTinRequired,
  };
}

function mapKycVerification(
  session: OnrampSession,
  result: unknown
): PresentKycInfoVerificationResult {
  if (isRecord(result) && result.status === 'Confirmed') {
    return { status: 'confirmed' };
  }
  if (isRecord(result) && result.status === 'UpdateAddress') {
    return {
      status: 'updateAddress',
      updateAddress: (address: Address) =>
        presentKycInfoVerificationAddress(session, address),
    };
  }
  throw stripeErrorFromNative(result);
}

/** @internal */
export async function presentKycInfoVerificationAddress(
  session: OnrampSession,
  updatedAddress: Address | null
): Promise<PresentKycInfoVerificationResult> {
  requireLive(session);
  const result = await nativeCall(() =>
    nativeOnramp().presentKycInfoVerification(updatedAddress)
  );
  return mapKycVerification(session, result);
}

/**
 * Preview. Attaches KYC fields to the current Link user. Requires an
 * authenticated Link user.
 *
 * @beta
 */
export async function attachKycInfo(
  session: OnrampSession,
  kycInfo: KycInfo
): Promise<void> {
  requireLive(session);
  await nativeCall(() => nativeOnramp().attachKycInfo(kycInfo));
}

/**
 * Preview. Presents UI to verify KYC information. Requires an authenticated
 * Link user and a prior `attachKycInfo`. `updateAddress` is a successful
 * result: call `updateAddress` with the corrected address. Cancel and
 * failure throw.
 *
 * @beta
 */
export async function presentKycInfoVerification(
  session: OnrampSession
): Promise<PresentKycInfoVerificationResult> {
  return presentKycInfoVerificationAddress(session, null);
}

/**
 * Preview. Presents UI for the user to accept attestation. Requires an
 * authenticated Link user. Cancel and failure throw.
 *
 * @beta
 */
export async function presentUserAttestation(
  session: OnrampSession
): Promise<void> {
  requireLive(session);
  const result = await nativeCall(() =>
    nativeOnramp().presentUserAttestation()
  );
  if (isRecord(result) && result.status === 'Confirmed') {
    return;
  }
  throw stripeErrorFromNative(result);
}

/**
 * Preview. Creates an identity verification session and launches document
 * verification. Requires an authenticated Link user. Cancel and failure
 * throw.
 *
 * @beta
 */
export async function verifyIdentity(session: OnrampSession): Promise<void> {
  requireLive(session);
  await nativeCall(() => nativeOnramp().verifyIdentity());
}

/**
 * Preview. Retrieves missing MiCA / CRS/CARF compliance identifier
 * requirements. Requires an authenticated Link user.
 *
 * @beta
 */
export async function retrieveMissingIdentifiers(
  session: OnrampSession
): Promise<ComplianceIdentifierRequirements> {
  requireLive(session);
  const result = await nativeCall(() =>
    nativeOnramp().retrieveMissingIdentifiers()
  );
  const requirements = asRequirements(result);
  if (requirements == null) {
    throw stripeErrorFromNative(result);
  }
  return requirements;
}

/**
 * Preview. Submits compliance identifiers for the current Link user.
 * Requires an authenticated Link user.
 *
 * @beta
 */
export async function submitIdentifiers(
  session: OnrampSession,
  identifiers: ComplianceIdentifier[]
): Promise<SubmitIdentifiersSuccess> {
  requireLive(session);
  const result = await nativeCall(() =>
    nativeOnramp().submitIdentifiers(identifiers)
  );
  const requirements = asRequirements(result);
  if (
    requirements == null ||
    !isRecord(result) ||
    typeof result.completed !== 'boolean'
  ) {
    throw stripeErrorFromNative(result);
  }
  const invalidIdentifiers = asStringArray(result.invalidIdentifiers);
  if (invalidIdentifiers == null) {
    throw stripeErrorFromNative(result);
  }
  return {
    ...requirements,
    completed: result.completed,
    invalidIdentifiers,
  };
}

/**
 * Preview. Retrieves additional KYC requirements and presents document and
 * questionnaire collection when needed. Requires an authenticated Link user.
 * Returns `submitted`, `pendingVerification`, or `notRequired`. Submission
 * is asynchronous and does not mean verification has completed. Cancel and
 * failure throw.
 *
 * @beta
 */
export async function fulfillKycRequirements(
  session: OnrampSession
): Promise<FulfillKycRequirementsSuccess> {
  requireLive(session);
  const result = await nativeCall(() =>
    nativeOnramp().fulfillKycRequirements()
  );
  if (isRecord(result) && result.status === 'Submitted') {
    return { status: 'submitted' };
  }
  if (isRecord(result) && result.status === 'PendingVerification') {
    return { status: 'pendingVerification' };
  }
  if (isRecord(result) && result.status === 'NotRequired') {
    return { status: 'notRequired' };
  }
  throw stripeErrorFromNative(result);
}

function mapPartnerTerms(result: unknown): PartnerTermsSuccess {
  if (isRecord(result) && result.status === 'Accepted') {
    return { status: 'accepted' };
  }
  if (isRecord(result) && result.status === 'NotRequired') {
    return { status: 'notRequired' };
  }
  throw stripeErrorFromNative(result);
}

/**
 * Preview. Presents transaction terms when acceptance is required. Call
 * before checkout. Requires an authenticated Link user. Returns `accepted`
 * or `notRequired`. Cancel and failure throw.
 *
 * @beta
 */
export async function presentTermsAndConditionsIfNeeded(
  session: OnrampSession
): Promise<PartnerTermsSuccess> {
  requireLive(session);
  const result = await nativeCall(() =>
    nativeOnramp().presentTermsAndConditionsIfNeeded()
  );
  return mapPartnerTerms(result);
}

/**
 * Preview. Presents partner terms of service when acceptance is required.
 * Call during onboarding after Link authentication. Returns `accepted` or
 * `notRequired`. Cancel and failure throw.
 *
 * @beta
 */
export async function presentTermsOfServiceIfNeeded(
  session: OnrampSession
): Promise<PartnerTermsSuccess> {
  requireLive(session);
  const result = await nativeCall(() =>
    nativeOnramp().presentTermsOfServiceIfNeeded()
  );
  return mapPartnerTerms(result);
}
