import { NativeModules, TurboModuleRegistry } from 'react-native';

import type { Spec } from './specs/NativeStripeConnectModule';

export type ConnectAuthNative = Pick<
  Spec,
  'openAuthenticatedWebView' | 'downloadAndShareFile'
> &
  Partial<
    Pick<
      Spec,
      'authWebViewDeepLinkHandled' | 'pollAndClearPendingStripeConnectUrls'
    >
  >;

function hasAuth(value: unknown): value is ConnectAuthNative {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as ConnectAuthNative;
  return (
    typeof candidate.openAuthenticatedWebView === 'function' &&
    typeof candidate.downloadAndShareFile === 'function'
  );
}

// StripeConnect is the package module. The root facade forwards here, so
// there is no StripeUnextracted fallback.
export function loadConnectAuthNative(): ConnectAuthNative | null {
  const candidates: unknown[] = [
    TurboModuleRegistry.get('StripeConnect'),
    NativeModules.StripeConnect,
  ];
  for (const candidate of candidates) {
    if (hasAuth(candidate)) {
      return candidate;
    }
  }
  return null;
}
