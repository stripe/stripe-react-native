import { FailedError } from '@stripe/react-native-core';
import { useOnrampContext, waiterFor } from './provider';
import { SESSION_DESTROYED } from './session';
import type { OnrampSession, OnrampSource } from './types';

const MISSING_SESSION =
  'This hook requires an Onramp session. Pass { onramp } or mount StripeOnrampProvider.';

type ResolvedSource = {
  status: 'missing' | 'loading' | 'ready' | 'error' | 'destroyed';
  session: OnrampSession | null;
  error: Error | null;
  wait: () => Promise<OnrampSession>;
};

function rejectWith(message: string): () => Promise<OnrampSession> {
  return () => Promise.reject(new FailedError(message));
}

function fromExplicit(source: OnrampSource): ResolvedSource {
  if (!('reload' in source)) {
    const ready = source.status === 'ready';
    return {
      status: source.status,
      session: ready ? source : null,
      error: null,
      wait: ready
        ? () => Promise.resolve(source)
        : rejectWith(SESSION_DESTROYED),
    };
  }
  return {
    status: source.status,
    session: source.status === 'ready' ? source : null,
    error: source.error,
    wait: waiterFor(source) ?? rejectWith(MISSING_SESSION),
  };
}

/** Resolves the session a hook uses: `{ onramp }` first, then the provider. */
export function useOnrampSource(explicit?: OnrampSource): ResolvedSource {
  const context = useOnrampContext();
  if (explicit != null) {
    return fromExplicit(explicit);
  }
  if (context == null) {
    return {
      status: 'missing',
      session: null,
      error: null,
      wait: rejectWith(MISSING_SESSION),
    };
  }
  return {
    status: context.result.status,
    session: context.session,
    error: context.result.error,
    wait: context.waitForSession,
  };
}
