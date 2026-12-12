import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MutableRefObject,
} from 'react';
import { FailedError } from '@stripe/react-native-core';
import { withLinkAuthRetry } from './auth';
import { useOnrampSource } from './source';
import { useLatest } from './useLatest';
import type {
  OnrampActionStatus,
  OnrampProbeStatus,
  OnrampSession,
  OnrampSource,
} from './types';

type Run<T> = (session: OnrampSession) => Promise<T>;

/** A ref that is `false` after unmount, so late results skip `setState`. */
function useMounted(): MutableRefObject<boolean> {
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return mounted;
}

function asError(caught: unknown): Error {
  return caught instanceof Error ? caught : new FailedError(String(caught));
}

function runOnce<T>(
  session: OnrampSession,
  run: Run<T>,
  retry: boolean
): Promise<T> {
  return retry ? withLinkAuthRetry(session, () => run(session)) : run(session);
}

type ActionConfig = {
  name: string;
  onramp?: OnrampSource;
  enabled?: boolean;
  retry: boolean;
  ready?: boolean;
};

type ActionState<T> = {
  status: OnrampActionStatus;
  result: T | undefined;
  error: Error | null;
  can: boolean;
  execute: (run: Run<T>) => Promise<T>;
};

/** Shared state for action hooks: `idle | pending | completed | error`. */
export function useOnrampAction<T>(config: ActionConfig): ActionState<T> {
  const source = useOnrampSource(config.onramp);
  const sourceRef = useLatest(source);
  const enabled = config.enabled !== false;
  const enabledRef = useLatest(enabled);
  const retryRef = useLatest(config.retry);
  const pendingRef = useRef(false);
  const mounted = useMounted();
  const [state, setState] = useState<{
    status: OnrampActionStatus;
    result: T | undefined;
    error: Error | null;
  }>({ status: 'idle', result: undefined, error: null });
  const { name } = config;

  const execute = useCallback(
    async (run: Run<T>) => {
      if (!enabledRef.current) {
        throw new FailedError(`${name} is disabled.`);
      }
      if (pendingRef.current) {
        throw new FailedError(`${name} is already running.`);
      }
      pendingRef.current = true;
      setState((previous) => ({ ...previous, status: 'pending', error: null }));
      try {
        const session = await sourceRef.current.wait();
        const result = await runOnce(session, run, retryRef.current);
        if (mounted.current) {
          setState({ status: 'completed', result, error: null });
        }
        return result;
      } catch (caught) {
        const failure = asError(caught);
        if (mounted.current) {
          setState({ status: 'error', result: undefined, error: failure });
        }
        throw failure;
      } finally {
        pendingRef.current = false;
      }
    },
    [name, sourceRef, enabledRef, retryRef, mounted]
  );

  return {
    status: state.status,
    result: state.result,
    error: state.error,
    can:
      enabled &&
      source.status === 'ready' &&
      state.status !== 'pending' &&
      config.ready !== false,
    execute,
  };
}

type ProbeConfig = {
  name: string;
  onramp?: OnrampSource;
  autoLoad: boolean;
  manual: boolean;
  retry: boolean;
  key?: unknown;
};

type ProbeState<T> = {
  status: OnrampProbeStatus;
  value: T | undefined;
  error: Error | null;
  canLoad: boolean;
  load: () => Promise<T>;
};

type ProbeData<T> = {
  status: OnrampProbeStatus;
  value: T | undefined;
  error: Error | null;
  key: unknown;
  session: OnrampSession | null;
};

/** Shared state for session and probe hooks: `idle | loading | ready | error`. */
export function useOnrampProbe<T>(
  config: ProbeConfig,
  run: Run<T>
): ProbeState<T> {
  const source = useOnrampSource(config.onramp);
  const sourceRef = useLatest(source);
  const runRef = useLatest(run);
  const retryRef = useLatest(config.retry);
  const manualRef = useLatest(config.manual);
  const keyRef = useLatest(config.key);
  const mounted = useMounted();
  const token = useRef(0);
  const [state, setState] = useState<ProbeData<T>>({
    status: 'idle',
    value: undefined,
    error: null,
    key: undefined,
    session: null,
  });
  const { name, autoLoad, key } = config;
  const session = source.session;

  const load = useCallback(async () => {
    if (!manualRef.current) {
      throw new FailedError(`${name} is disabled.`);
    }
    const current = ++token.current;
    const loadedFor = {
      key: keyRef.current,
      session: sourceRef.current.session,
    };
    const settle = (next: Omit<ProbeData<T>, 'key' | 'session'>) => {
      if (mounted.current && current === token.current) {
        setState({ ...next, ...loadedFor });
      }
    };
    settle({ status: 'loading', value: undefined, error: null });
    try {
      const loaded = await sourceRef.current.wait();
      const value = await runOnce(loaded, runRef.current, retryRef.current);
      settle({ status: 'ready', value, error: null });
      return value;
    } catch (caught) {
      const failure = asError(caught);
      settle({ status: 'error', value: undefined, error: failure });
      throw failure;
    }
  }, [name, manualRef, keyRef, sourceRef, runRef, retryRef, mounted]);

  useEffect(() => {
    if (!autoLoad || session == null) {
      return;
    }
    load().catch(() => undefined);
  }, [autoLoad, session, key, load]);

  const { status, value, error } = state;
  if (source.status === 'destroyed') {
    return {
      status: 'idle',
      value: undefined,
      error: null,
      canLoad: false,
      load,
    };
  }
  if (autoLoad && source.status === 'loading') {
    return { status: 'loading', value, error, canLoad: false, load };
  }
  if (autoLoad && source.status === 'error') {
    return {
      status: 'error',
      value,
      error: source.error,
      canLoad: false,
      load,
    };
  }
  if (
    autoLoad &&
    session != null &&
    (state.key !== key || state.session !== session)
  ) {
    return {
      status: 'loading',
      value: undefined,
      error: null,
      canLoad: false,
      load,
    };
  }
  return {
    status,
    value,
    error,
    canLoad: config.manual && source.status === 'ready' && status !== 'loading',
    load,
  };
}
