import { FailedError } from '@stripe/react-native-core';
import { callNative } from './native';
import { sessionInternals } from './session';
import type { AuthorizeSuccess, LinkUserInfo, OnrampSession } from './types';

const AUTH_ERROR_CODES = new Set([
  'consumer_session_credentials_invalid',
  'consumer_session_expired',
]);

const MISSING_AUTH_INTENT =
  'refreshLinkAuth requires getAuthIntentId on createOnramp or StripeOnrampProvider.';

/**
 * Preview. Whether a thrown Onramp error means the Link session must be
 * authenticated again.
 */
export function isAuthError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const record = error as { stripeErrorCode?: unknown; apiErrorCode?: unknown };
  const code = record.stripeErrorCode ?? record.apiErrorCode;
  return typeof code === 'string' && AUTH_ERROR_CODES.has(code);
}

/** Preview. Whether the email belongs to an existing Link consumer. */
export async function hasLinkAccount(
  onramp: OnrampSession,
  email: string
): Promise<boolean> {
  const { native } = sessionInternals(onramp);
  const result = await callNative(() => native.hasLinkAccount(email));
  return result.hasLinkAccount === true;
}

/**
 * Preview. Authorizes a Link auth intent and authenticates the user if needed.
 * Resolves `consented` or `denied`. Cancel and failure throw.
 */
export async function authorize(
  onramp: OnrampSession,
  linkAuthIntentId: string
): Promise<AuthorizeSuccess> {
  const { native } = sessionInternals(onramp);
  const result = await callNative(() =>
    native.onrampAuthorize(linkAuthIntentId)
  );
  if (result.status === 'Consented' && typeof result.customerId === 'string') {
    return { status: 'consented', customerId: result.customerId };
  }
  if (result.status === 'Denied') {
    return { status: 'denied' };
  }
  throw new FailedError(
    `Unexpected authorize status: ${String(result.status)}`
  );
}

/**
 * Preview. Mints a new Link auth intent with the session's `getAuthIntentId`,
 * then calls {@link authorize}. Throws when no `getAuthIntentId` is bound.
 */
export async function refreshLinkAuth(
  onramp: OnrampSession
): Promise<AuthorizeSuccess> {
  const { getAuthIntentId } = sessionInternals(onramp);
  if (getAuthIntentId == null) {
    throw new FailedError(MISSING_AUTH_INTENT);
  }
  return authorize(onramp, await getAuthIntentId());
}

function canRefreshLinkAuth(onramp: OnrampSession): boolean {
  try {
    return sessionInternals(onramp).getAuthIntentId != null;
  } catch {
    return false;
  }
}

/**
 * Preview. Runs `fn`. On an auth error, refreshes Link auth once and runs `fn`
 * once more. A `denied` refresh, a session without `getAuthIntentId`, or a
 * session that went away during `fn`, rethrows the original error. Other
 * errors propagate unchanged.
 */
export async function withLinkAuthRetry<T>(
  onramp: OnrampSession,
  fn: () => Promise<T>
): Promise<T> {
  try {
    return await fn();
  } catch (caught) {
    // Reading the session can throw "destroyed" when it went away during fn.
    // That must not replace the error fn already threw.
    if (!isAuthError(caught) || !canRefreshLinkAuth(onramp)) {
      throw caught;
    }
    const refreshed = await refreshLinkAuth(onramp);
    if (refreshed.status !== 'consented') {
      throw caught;
    }
    return fn();
  }
}

/** Preview. Authenticates with a one-time Link auth token client secret. */
export async function authenticateUserWithToken(
  onramp: OnrampSession,
  linkAuthTokenClientSecret: string
): Promise<void> {
  const { native } = sessionInternals(onramp);
  await callNative(() =>
    native.authenticateUserWithToken(linkAuthTokenClientSecret)
  );
}

/** Preview. Registers a new Link user. Resolves the crypto customer id. */
export async function registerLinkUser(
  onramp: OnrampSession,
  info: LinkUserInfo
): Promise<string> {
  const { native } = sessionInternals(onramp);
  const result = await callNative(() => native.registerLinkUser({ ...info }));
  if (typeof result.customerId !== 'string') {
    throw new FailedError('Missing crypto customer id');
  }
  return result.customerId;
}

/** Preview. Updates the Link user's phone number (E.164). */
export async function updatePhoneNumber(
  onramp: OnrampSession,
  phone: string
): Promise<void> {
  const { native } = sessionInternals(onramp);
  await callNative(() => native.updatePhoneNumber(phone));
}

/**
 * Preview. Logs out of the Link account and destroys the session. iOS and
 * Android both leave Onramp unconfigured, so a later call fails the same way.
 */
export async function logOut(onramp: OnrampSession): Promise<void> {
  const internals = sessionInternals(onramp);
  try {
    await callNative(() => internals.native.logout());
  } finally {
    await internals.session.destroy();
  }
}
