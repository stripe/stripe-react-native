import { createContext, useContext } from 'react';
import type { OnrampSession } from './types';

export type OnrampContextValue = {
  session: OnrampSession | null;
  status: 'loading' | 'ready' | 'error' | 'destroyed';
  error: Error | null;
  reload: () => Promise<void>;
  destroy: () => Promise<void>;
};

export const OnrampContext = createContext<OnrampContextValue | null>(null);

export function useOnrampContext(): OnrampContextValue | null {
  return useContext(OnrampContext);
}
