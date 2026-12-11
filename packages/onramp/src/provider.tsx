import React, {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  FailedError,
  useStripeClient,
  type StripeClient,
} from '@stripe/react-native-core';
// @internal on the client module. It is not on the core public entry.
// eslint-disable-next-line no-restricted-imports
import { compareClientToProcessClient } from '@stripe/react-native-core/src/client';
import { createOnramp, linkSource, onSessionTeardown } from './session';
import { useLatest } from './useLatest';
import type {
  CreateOnrampOptions,
  OnrampSession,
  OnrampStatus,
  UseOnrampResult,
} from './types';

const MISSING_CLIENT =
  'StripeOnrampProvider requires a StripeClient. Pass client or mount StripeClientProvider.';
const CLIENT_MISMATCH =
  'StripeOnrampProvider can only use the installed Stripe client.';
const MISSING_PROVIDER = 'useOnramp requires StripeOnrampProvider.';
const DESTROYED = 'This Onramp session has been destroyed.';

export type OnrampContextValue = {
  result: UseOnrampResult;
  session: OnrampSession | null;
  waitForSession: () => Promise<OnrampSession>;
};

const OnrampContext = React.createContext<OnrampContextValue | null>(null);

const waitersByResult = new WeakMap<object, () => Promise<OnrampSession>>();

/** Preview. Props for `StripeOnrampProvider`. */
export type StripeOnrampProviderProps = {
  /** Defaults to the `StripeClientProvider` client. */
  client?: StripeClient;
  /** Onramp options, or a function that resolves them. */
  getConfiguration: CreateOnrampOptions | (() => Promise<CreateOnrampOptions>);
  /** Mints a Link auth intent id. Takes precedence over the configuration's. */
  getAuthIntentId?: () => Promise<string>;
  children: React.ReactNode;
};

type Deferred = {
  promise: Promise<OnrampSession>;
  resolve: (session: OnrampSession | PromiseLike<OnrampSession>) => void;
  reject: (error: Error) => void;
};

function deferred(): Deferred {
  let resolve!: Deferred['resolve'];
  let reject!: Deferred['reject'];
  const promise = new Promise<OnrampSession>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  promise.catch(() => undefined);
  return { promise, resolve, reject };
}

function resolveAll(waiters: React.MutableRefObject<Array<() => void>>): void {
  const settled = waiters.current;
  waiters.current = [];
  settled.forEach((resolve) => resolve());
}

async function resolveConfiguration(
  getConfiguration: StripeOnrampProviderProps['getConfiguration'],
  getAuthIntentId: React.MutableRefObject<(() => Promise<string>) | undefined>
): Promise<CreateOnrampOptions> {
  const configuration =
    typeof getConfiguration === 'function'
      ? await getConfiguration()
      : getConfiguration;
  const fallback = configuration.getAuthIntentId;
  if (getAuthIntentId.current == null && fallback == null) {
    return configuration;
  }
  return {
    ...configuration,
    getAuthIntentId: () => (getAuthIntentId.current ?? fallback)!(),
  };
}

/**
 * Preview. Creates an Onramp session with {@link createOnramp} and provides it
 * to `useOnramp` and the Onramp hooks. Destroys it on unmount. A client prop,
 * or a nested client, that differs from the installed process client fails
 * with `client_mismatch` on iOS and Android. This does not install the client.
 */
export function StripeOnrampProvider({
  client: clientProp,
  getConfiguration,
  getAuthIntentId,
  children,
}: StripeOnrampProviderProps): React.ReactElement {
  const contextClient = useStripeClient();
  const client = clientProp ?? contextClient;
  const getConfigurationRef = useLatest(getConfiguration);
  const getAuthIntentIdRef = useLatest(getAuthIntentId);
  const pending = useRef<Deferred | null>(null);
  if (pending.current == null) {
    pending.current = deferred();
  }
  const reloadWaiters = useRef<Array<() => void>>([]);
  const cancelRun = useRef<(() => void) | null>(null);
  const [generation, setGeneration] = useState(0);
  const [state, setState] = useState<{
    status: OnrampStatus;
    error: Error | null;
    session: OnrampSession | null;
  }>({ status: 'loading', error: null, session: null });

  useEffect(() => {
    let alive = true;
    let created: OnrampSession | null = null;
    const waiter = pending.current!;
    const cancel = () => {
      alive = false;
      // A restart hands the waiters to the next run. Unmount and destroy() reject below.
      const next = deferred();
      waiter.resolve(next.promise);
      pending.current = next;
      if (created != null) {
        void created.destroy();
      }
    };
    cancelRun.current = cancel;
    setState((previous) =>
      previous.status === 'loading' && previous.session == null
        ? previous
        : { status: 'loading', error: null, session: null }
    );
    void (async () => {
      try {
        if (client == null) {
          throw new FailedError(MISSING_CLIENT);
        }
        if (compareClientToProcessClient(client) === 'mismatch') {
          throw new FailedError(CLIENT_MISMATCH, {
            stripeErrorCode: 'client_mismatch',
          });
        }
        const configuration = await resolveConfiguration(
          getConfigurationRef.current,
          getAuthIntentIdRef
        );
        if (!alive) {
          return;
        }
        created = await createOnramp(client, configuration);
        if (!alive) {
          await created.destroy();
          return;
        }
        onSessionTeardown(created, () => {
          // cancel() clears alive first, so only a teardown from outside the provider lands here.
          if (alive) {
            setState({ status: 'destroyed', error: null, session: null });
          }
        });
        waiter.resolve(created);
        setState({ status: 'ready', error: null, session: created });
      } catch (caught) {
        if (!alive) {
          return;
        }
        const failure =
          caught instanceof Error ? caught : new FailedError(String(caught));
        waiter.reject(failure);
        setState({ status: 'error', error: failure, session: null });
      }
      resolveAll(reloadWaiters);
    })();
    return cancel;
  }, [client, generation, getConfigurationRef, getAuthIntentIdRef]);

  // Rejects waiters on a real unmount. StrictMode re-runs setup synchronously
  // after this cleanup, so a microtask later `mounted` is true again and the
  // waiters stay with the next run.
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      void Promise.resolve().then(() => {
        if (!mounted.current) {
          pending.current!.reject(new FailedError(DESTROYED));
          resolveAll(reloadWaiters);
        }
      });
    };
  }, []);

  const reload = useCallback(
    () =>
      new Promise<void>((resolve) => {
        reloadWaiters.current.push(resolve);
        setGeneration((value) => value + 1);
      }),
    []
  );

  const destroy = useCallback(async () => {
    cancelRun.current?.();
    cancelRun.current = null;
    pending.current!.reject(new FailedError(DESTROYED));
    pending.current = deferred();
    resolveAll(reloadWaiters);
    setState({ status: 'destroyed', error: null, session: null });
  }, []);

  const value = useMemo<OnrampContextValue>(() => {
    const result = {
      status: state.status,
      error: state.error,
      reload,
      destroy,
    } as UseOnrampResult;
    const waitForSession = () => {
      if (state.session != null) {
        return Promise.resolve(state.session);
      }
      if (state.status === 'error') {
        return Promise.reject(state.error);
      }
      if (state.status === 'destroyed') {
        return Promise.reject(new FailedError(DESTROYED));
      }
      return pending.current!.promise;
    };
    // Idempotent and WeakMap-keyed, so discarded renders are harmless.
    if (state.session != null) {
      linkSource(result, state.session);
    }
    waitersByResult.set(result, waitForSession);
    return { result, session: state.session, waitForSession };
  }, [state, reload, destroy]);

  return (
    <OnrampContext.Provider value={value}>{children}</OnrampContext.Provider>
  );
}

/**
 * Preview. Reads the session from the nearest `StripeOnrampProvider`.
 * `status` is `loading`, `ready`, `error`, or `destroyed`.
 */
export function useOnramp(): UseOnrampResult {
  const context = useContext(OnrampContext);
  if (context == null) {
    throw new FailedError(MISSING_PROVIDER);
  }
  return context.result;
}

export function useOnrampContext(): OnrampContextValue | null {
  return useContext(OnrampContext);
}

export function waiterFor(
  result: object
): (() => Promise<OnrampSession>) | undefined {
  return waitersByResult.get(result);
}
