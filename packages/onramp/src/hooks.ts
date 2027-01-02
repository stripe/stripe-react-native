import { useCallback, useEffect, useRef, useState } from 'react';
import { FailedError } from '@stripe/react-native-core';
import { useOnrampContext } from './context';
import {
  authenticateUserWithToken,
  authorize,
  hasLinkAccount,
  isAuthError,
  logOut,
  refreshLinkAuth,
  registerLinkUser,
  sessionAuthIntentId,
  updatePhoneNumber,
} from './onramp';
import type { AuthorizeSuccess, LinkUserInfo, OnrampSession } from './types';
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
  load: (session: OnrampSession, lookupKey: string) => Promise<T>
): {
  status: LookupStatus;
  value: T | undefined;
  error: Error | null;
  reload: () => Promise<void>;
} {
  const [status, setStatus] = useState<LookupStatus>(
    enabled ? 'loading' : 'idle'
  );
  const [value, setValue] = useState<T | undefined>(undefined);
  const [error, setError] = useState<Error | null>(null);
  const loadRef = useRef(load);
  loadRef.current = load;
  const token = useRef(0);

  const run = useCallback(async () => {
    const current = ++token.current;
    if (!enabled) {
      setStatus('idle');
      setValue(undefined);
      setError(null);
      return;
    }
    if (session == null) {
      setStatus('loading');
      setValue(undefined);
      setError(null);
      return;
    }
    setStatus('loading');
    setError(null);
    try {
      const next = await loadRef.current(session, lookupKey);
      if (token.current !== current) {
        return;
      }
      setValue(next);
      setStatus('ready');
    } catch (caught) {
      if (token.current !== current) {
        return;
      }
      setValue(undefined);
      setError(asError(caught));
      setStatus('error');
    }
  }, [enabled, session, lookupKey]);

  useEffect(() => {
    run().catch(() => undefined);
  }, [run]);

  return { status, value, error, reload: run };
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

  const invoke = useCallback(async () => {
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
        next = await runRef.current(session);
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
          next = await runRef.current(session);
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
  }, [retry, session]);

  return {
    status,
    result,
    error,
    canRun: enabled && session != null && status !== 'pending',
    invoke,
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
