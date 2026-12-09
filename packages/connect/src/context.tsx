import React, { useMemo, useRef } from 'react';
import { useStripeClient, type StripeClient } from '@stripe/react-native-core';

import type { AppearanceOptions, ConnectFontSource } from './types';

type ConnectContextValue = {
  publishableKey: string;
  getClient: () => StripeClient;
  getClientSecret: () => Promise<string>;
  appearance?: AppearanceOptions;
  locale?: string;
  fonts?: ConnectFontSource[];
};

const ConnectContext = React.createContext<ConnectContextValue | null>(null);
ConnectContext.displayName = 'StripeConnect';

export function useConnectContext(): ConnectContextValue {
  const value = React.useContext(ConnectContext);
  if (!value) {
    throw new Error(
      'Connect components must be rendered inside StripeConnectProvider.'
    );
  }
  return value;
}

const MISSING_CLIENT =
  'StripeConnectProvider requires a StripeClient. Pass the client prop or render it inside StripeClientProvider.';

export function StripeConnectProvider({
  getClientSecret,
  client,
  appearance,
  locale,
  fonts,
  children,
}: {
  getClientSecret: () => Promise<string>;
  client?: StripeClient;
  appearance?: AppearanceOptions;
  locale?: string;
  fonts?: ConnectFontSource[];
  children: React.ReactNode;
}): React.ReactElement {
  const contextClient = useStripeClient();
  const resolved = client ?? contextClient;
  const getClientSecretRef = useRef(getClientSecret);
  getClientSecretRef.current = getClientSecret;
  const getClientSecretStable = useMemo(
    () => () => getClientSecretRef.current(),
    []
  );
  const clientRef = useRef(resolved);
  clientRef.current = resolved;
  const getClient = useMemo(() => () => clientRef.current as StripeClient, []);
  const publishableKey = resolved?.publishableKey;
  const value = useMemo<ConnectContextValue | null>(() => {
    if (!publishableKey) {
      return null;
    }
    return {
      publishableKey,
      getClient,
      getClientSecret: getClientSecretStable,
      appearance,
      locale,
      fonts,
    };
  }, [
    publishableKey,
    getClient,
    getClientSecretStable,
    appearance,
    locale,
    fonts,
  ]);

  if (!value) {
    throw new Error(MISSING_CLIENT);
  }

  return (
    <ConnectContext.Provider value={value}>{children}</ConnectContext.Provider>
  );
}
