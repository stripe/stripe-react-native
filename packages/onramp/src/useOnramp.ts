import { FailedError } from '@stripe/react-native-core';
import { useOnrampContext } from './context';
import type { OnrampSession } from './types';

const MISSING_PROVIDER = 'useOnramp requires a StripeOnrampProvider.';

/**
 * Preview. Result of `useOnramp`.
 *
 * @beta
 */
export type UseOnrampResult = {
  status: 'loading' | 'ready' | 'error' | 'destroyed';
  session: OnrampSession | null;
  error: Error | null;
  reload: () => Promise<void>;
  destroy: () => Promise<void>;
};

/**
 * Preview. Reads the Onramp session from the nearest `StripeOnrampProvider`.
 *
 * @beta
 */
export function useOnramp(): UseOnrampResult {
  const context = useOnrampContext();
  if (context == null) {
    return {
      status: 'error',
      session: null,
      error: new FailedError(MISSING_PROVIDER),
      reload: async () => undefined,
      destroy: async () => undefined,
    };
  }
  return {
    status: context.status,
    session: context.session,
    error: context.error,
    reload: context.reload,
    destroy: context.destroy,
  };
}
