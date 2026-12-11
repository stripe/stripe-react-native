import { useCallback } from 'react';
import {
  authenticateUserWithToken,
  authorize,
  hasLinkAccount,
  logOut,
  refreshLinkAuth,
  registerLinkUser,
  updatePhoneNumber,
} from './auth';
import { useOnrampAction, useOnrampProbe } from './hookCore';
import { useLatest } from './useLatest';
import { hasBoundAuthIntent } from './session';
import { useOnrampSource } from './source';
import type {
  AuthorizeSuccess,
  LinkUserInfo,
  OnrampActionStatus,
  OnrampHookOptions,
  OnrampProbeStatus,
  OnrampRetryHookOptions,
} from './types';

/** Preview. Looks up whether `email` has a Link account. Loads when the session is ready. */
export function useHasLinkAccount(
  options: OnrampHookOptions & { email: string }
): {
  status: OnrampProbeStatus;
  hasLinkAccount: boolean | undefined;
  error: Error | null;
  reload: () => Promise<void>;
} {
  const enabled = options.enabled !== false;
  const { email } = options;
  const probe = useOnrampProbe(
    {
      name: 'useHasLinkAccount',
      onramp: options.onramp,
      autoLoad: enabled,
      manual: enabled,
      retry: false,
      key: email,
    },
    (session) => hasLinkAccount(session, email)
  );
  const { load } = probe;
  const reload = useCallback(() => load().then(() => undefined), [load]);
  return {
    status: probe.status,
    hasLinkAccount: probe.value,
    error: probe.error,
    reload,
  };
}

/**
 * Preview. Mints a Link auth intent and authorizes it. Uses `getAuthIntentId`
 * when passed, else the session's.
 */
export function useAuthorizeLink(
  options: OnrampHookOptions & { getAuthIntentId?: () => Promise<string> } = {}
): {
  status: OnrampActionStatus;
  result: AuthorizeSuccess | undefined;
  error: Error | null;
  canAuthorize: boolean;
  authorize: () => Promise<AuthorizeSuccess>;
} {
  const latest = useLatest(options);
  const source = useOnrampSource(options.onramp);
  const action = useOnrampAction<AuthorizeSuccess>({
    name: 'useAuthorizeLink',
    onramp: options.onramp,
    enabled: options.enabled,
    retry: false,
    ready:
      options.getAuthIntentId != null ||
      (source.session != null && hasBoundAuthIntent(source.session)),
  });
  const { execute } = action;
  const run = useCallback(
    () =>
      execute(async (session) => {
        const mint = latest.current.getAuthIntentId;
        return mint == null
          ? refreshLinkAuth(session)
          : authorize(session, await mint());
      }),
    [execute, latest]
  );
  return {
    status: action.status,
    result: action.result,
    error: action.error,
    canAuthorize: action.can,
    authorize: run,
  };
}

/** Preview. Authenticates with a Link auth token client secret from your server. */
export function useAuthenticateUserWithToken(
  options: OnrampHookOptions & {
    getLinkAuthTokenClientSecret: () => Promise<string>;
  }
): {
  status: OnrampActionStatus;
  error: Error | null;
  canAuthenticate: boolean;
  authenticate: () => Promise<void>;
} {
  const latest = useLatest(options);
  const action = useOnrampAction<void>({
    name: 'useAuthenticateUserWithToken',
    onramp: options.onramp,
    enabled: options.enabled,
    retry: false,
  });
  const { execute } = action;
  const authenticate = useCallback(
    () =>
      execute(async (session) =>
        authenticateUserWithToken(
          session,
          await latest.current.getLinkAuthTokenClientSecret()
        )
      ),
    [execute, latest]
  );
  return {
    status: action.status,
    error: action.error,
    canAuthenticate: action.can,
    authenticate,
  };
}

/** Preview. Registers a new Link user. */
export function useRegisterLinkUser(
  options: OnrampHookOptions & { getLinkUserInfo: () => Promise<LinkUserInfo> }
): {
  status: OnrampActionStatus;
  customerId: string | undefined;
  error: Error | null;
  canSubmit: boolean;
  submit: () => Promise<string>;
} {
  const latest = useLatest(options);
  const action = useOnrampAction<string>({
    name: 'useRegisterLinkUser',
    onramp: options.onramp,
    enabled: options.enabled,
    retry: false,
  });
  const { execute } = action;
  const submit = useCallback(
    () =>
      execute(async (session) =>
        registerLinkUser(session, await latest.current.getLinkUserInfo())
      ),
    [execute, latest]
  );
  return {
    status: action.status,
    customerId: action.result,
    error: action.error,
    canSubmit: action.can,
    submit,
  };
}

/** Preview. Updates the Link user's phone number. Retries once after an auth error. */
export function useUpdatePhoneNumber(
  options: OnrampRetryHookOptions & { getPhoneNumber: () => Promise<string> }
): {
  status: OnrampActionStatus;
  error: Error | null;
  canSubmit: boolean;
  submit: () => Promise<void>;
} {
  const latest = useLatest(options);
  const action = useOnrampAction<void>({
    name: 'useUpdatePhoneNumber',
    onramp: options.onramp,
    enabled: options.enabled,
    retry: options.retry !== false,
  });
  const { execute } = action;
  const submit = useCallback(
    () =>
      execute(async (session) =>
        updatePhoneNumber(session, await latest.current.getPhoneNumber())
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

/** Preview. Logs out of the Link account. */
export function useLogOut(options: OnrampHookOptions = {}): {
  status: OnrampActionStatus;
  error: Error | null;
  canLogOut: boolean;
  logOut: () => Promise<void>;
} {
  const action = useOnrampAction<void>({
    name: 'useLogOut',
    onramp: options.onramp,
    enabled: options.enabled,
    retry: false,
  });
  const { execute } = action;
  const run = useCallback(
    () => execute((session) => logOut(session)),
    [execute]
  );
  return {
    status: action.status,
    error: action.error,
    canLogOut: action.can,
    logOut: run,
  };
}
