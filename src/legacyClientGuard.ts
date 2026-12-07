import { useCallback } from 'react';
import {
  useLegacyClientGuard,
  type LegacyClientMismatchError,
} from '@stripe/react-native-core';

/**
 * @internal
 * Short-circuits legacy hook call sites under a nested provider whose client
 * differs from the process client. Imperative `functions.ts` exports must not
 * use this helper.
 */
export function useLegacyHookClientGuard() {
  const { check } = useLegacyClientGuard();
  const guard = useCallback(
    <T extends { error?: unknown }>(run: () => Promise<T>): Promise<T> => {
      const mismatch: LegacyClientMismatchError | null = check();
      if (mismatch) {
        return Promise.resolve({ error: mismatch } as T);
      }
      return run();
    },
    [check]
  );
  return { guard, check };
}
