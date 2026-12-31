import { useCallback, useEffect, useRef, useState } from 'react';
import { FailedError } from '@stripe/react-native-core';

const LOAD_FAILED = 'The operation failed';

type NativeController = {
  destroy(): Promise<void>;
};

type UseNativeControllerStatus = 'loading' | 'ready' | 'error';

type UseNativeControllerResult<T extends NativeController> = {
  controller: T | null;
  status: UseNativeControllerStatus;
  error: Error | null;
  reload: () => Promise<void>;
};

/** Keeps an `Error`, and wraps any other rejection in a `FailedError`. */
export function asError(caught: unknown): Error {
  return caught instanceof Error ? caught : new FailedError(LOAD_FAILED);
}

function sameDeps(
  previous: React.DependencyList,
  next: React.DependencyList
): boolean {
  return (
    previous.length === next.length &&
    previous.every((value, index) => Object.is(value, next[index]))
  );
}

/**
 * Creates a native controller, re-creates it when `deps` change, and destroys
 * it on unmount. A load that finishes after a newer load or after unmount is
 * destroyed and discarded. The live slot stays native.
 */
export function useNativeController<T extends NativeController>(
  create: () => Promise<T>,
  deps: React.DependencyList
): UseNativeControllerResult<T> {
  const createRef = useRef(create);
  createRef.current = create;
  const loadToken = useRef(0);
  const reloadWaiters = useRef<Array<() => void>>([]);
  const mounted = useRef(true);
  const storedInputs = useRef<{
    deps: React.DependencyList;
    generation: number;
  } | null>(null);
  const [generation, setGeneration] = useState(0);
  const [controller, setController] = useState<T | null>(null);
  const [status, setStatus] = useState<UseNativeControllerStatus>('loading');
  const [error, setError] = useState<Error | null>(null);

  const settleReload = () => {
    const waiters = reloadWaiters.current;
    reloadWaiters.current = [];
    waiters.forEach((resolve) => resolve());
  };

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      settleReload();
    };
  }, []);

  useEffect(() => {
    storedInputs.current = { deps: [...deps], generation };
    const token = ++loadToken.current;
    let cancelled = false;
    let created: T | null = null;
    setStatus('loading');
    setError(null);
    setController(null);
    const load = async () => {
      try {
        const next = await createRef.current();
        if (cancelled || loadToken.current !== token) {
          await next.destroy();
          return;
        }
        created = next;
        setController(next);
        setStatus('ready');
        setError(null);
      } catch (caught) {
        if (cancelled || loadToken.current !== token) {
          return;
        }
        setController(null);
        setError(asError(caught));
        setStatus('error');
      } finally {
        if (loadToken.current === token) {
          settleReload();
        }
      }
    };
    load().catch(() => undefined);
    return () => {
      cancelled = true;
      if (created) {
        created.destroy().catch(() => undefined);
        created = null;
      }
    };
    // Callers list the inputs that should re-create the controller.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [generation, ...deps]);

  const reload = useCallback(() => {
    if (!mounted.current) {
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      reloadWaiters.current.push(resolve);
      setGeneration((value) => value + 1);
    });
  }, []);

  const stored = storedInputs.current;
  if (
    stored != null &&
    (stored.generation !== generation || !sameDeps(stored.deps, deps))
  ) {
    return { controller: null, status: 'loading', error: null, reload };
  }

  return { controller, status, error, reload };
}
