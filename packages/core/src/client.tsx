import React, { useContext, useEffect } from 'react';
import {
  AppRegistry,
  NativeModules,
  Platform,
  TurboModuleRegistry,
} from 'react-native';

import packageJson from '../package.json';
import {
  FailedError,
  stripeErrorFromNative,
  StripeWebUnsupportedError,
} from './errors';
import type { ConfigurationParams as ThreeDSecureConfiguration } from './threeDSecure';

const EXPO_PARTNER_ID = 'pp_partner_JBN7LkABco2yUu';

export type AppInfo = {
  name: string;
  version: string;
  url: string;
  partnerId?: string;
};

export type StripeClientOptions = {
  publishableKey: string;
  stripeAccountId?: string;
  iosMerchantIdentifier?: string;
  iosUrlScheme?: string;
  /**
   * Android ignores `iosUrlScheme` unless this is true. Redirect payment
   * methods need the scheme so PaymentSheet can open the return URL.
   */
  setReturnUrlSchemeOnAndroid?: boolean;
  threeDSecure?: ThreeDSecureConfiguration;
  advancedFraudSignalsEnabled?: boolean;
};

export type StripeClient = {
  readonly publishableKey: string;
  readonly stripeAccountId?: string;
  readonly iosMerchantIdentifier?: string;
  readonly iosUrlScheme?: string;
  readonly setReturnUrlSchemeOnAndroid?: boolean;
  readonly threeDSecure?: ThreeDSecureConfiguration;
  readonly advancedFraudSignalsEnabled?: boolean;
  readonly appInfo: AppInfo;
  createRadarSession(): Promise<string>;
};

type PackageJson = {
  name: string;
  version: string;
  repository: string | { url: string };
};

type NativeInitialiseParams = {
  publishableKey: string;
  appInfo: AppInfo;
  stripeAccountId?: string;
  threeDSecureParams?: ThreeDSecureConfiguration;
  merchantIdentifier?: string;
  urlScheme?: string;
  setReturnUrlSchemeOnAndroid?: boolean;
  advancedFraudSignalsEnabled?: boolean;
};

type RadarSessionResult = {
  id?: string;
  error?: {
    code?: string;
    message?: string;
    localizedMessage?: string;
    declineCode?: string;
    stripeErrorCode?: string;
    type?: string;
  };
};

type StripeNative = {
  initialise(params: NativeInitialiseParams): Promise<void>;
  createRadarSession(): Promise<RadarSessionResult>;
};

const StripeClientContext = React.createContext<StripeClient | null>(null);

let didRegisterHeadlessTask = false;
let installedClient: StripeClient | null = null;
let installedParams: NativeInitialiseParams | null = null;

function appInfoFromPackage(): AppInfo {
  const source = packageJson as PackageJson;
  const expo = Boolean(NativeModules.NativeUnimoduleProxy);
  const info: AppInfo = {
    name: expo ? `${source.name}/expo` : source.name,
    version: source.version,
    url:
      typeof source.repository === 'string'
        ? source.repository
        : source.repository.url,
  };
  if (expo) {
    info.partnerId = EXPO_PARTNER_ID;
  }
  return info;
}

function nativeParams(client: StripeClient): NativeInitialiseParams {
  const params: NativeInitialiseParams = {
    publishableKey: client.publishableKey,
    appInfo: client.appInfo,
  };
  if (client.stripeAccountId !== undefined) {
    params.stripeAccountId = client.stripeAccountId;
  }
  if (client.threeDSecure !== undefined) {
    params.threeDSecureParams = client.threeDSecure;
  }
  if (client.iosUrlScheme !== undefined) {
    params.urlScheme = client.iosUrlScheme;
  }
  if (client.setReturnUrlSchemeOnAndroid !== undefined) {
    params.setReturnUrlSchemeOnAndroid = client.setReturnUrlSchemeOnAndroid;
  }
  if (Platform.OS === 'ios' && client.iosMerchantIdentifier !== undefined) {
    params.merchantIdentifier = client.iosMerchantIdentifier;
  }
  if (client.advancedFraudSignalsEnabled !== undefined) {
    params.advancedFraudSignalsEnabled = client.advancedFraudSignalsEnabled;
  }
  return params;
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) {
    return true;
  }
  if (
    typeof a !== 'object' ||
    typeof b !== 'object' ||
    a === null ||
    b === null
  ) {
    return false;
  }
  const aRecord = a as Record<string, unknown>;
  const bRecord = b as Record<string, unknown>;
  const keys = Object.keys(aRecord);
  if (keys.length !== Object.keys(bRecord).length) {
    return false;
  }
  return keys.every(
    (key) =>
      Object.prototype.hasOwnProperty.call(bRecord, key) &&
      deepEqual(aRecord[key], bRecord[key])
  );
}

export async function installStripeClient(client: StripeClient): Promise<void> {
  if (Platform.OS === 'web') {
    throw new StripeWebUnsupportedError('createStripeClient');
  }

  if (installedClient === client) {
    return;
  }

  const params = nativeParams(client);
  if (deepEqual(installedParams, params)) {
    installedClient = client;
    return;
  }

  if (Platform.OS === 'android' && !didRegisterHeadlessTask) {
    AppRegistry.registerHeadlessTask('StripeKeepJsAwakeTask', () => {
      return () => new Promise<void>(() => {});
    });
    didRegisterHeadlessTask = true;
  }

  installedClient = null;
  installedParams = null;
  const stripe = TurboModuleRegistry.getEnforcing('StripeSdk') as StripeNative;
  try {
    await stripe.initialise(params);

    if (Platform.OS === 'android') {
      const onramp = TurboModuleRegistry.get(
        'OnrampSdk'
      ) as StripeNative | null;
      if (onramp) {
        await onramp.initialise(params);
      }
    }
  } catch (error) {
    throw stripeErrorFromNative(error);
  }

  installedClient = client;
  installedParams = params;
}

export function createStripeClient(options: StripeClientOptions): StripeClient {
  const appInfo = appInfoFromPackage();
  const client: StripeClient = {
    publishableKey: options.publishableKey,
    stripeAccountId: options.stripeAccountId,
    iosMerchantIdentifier: options.iosMerchantIdentifier,
    iosUrlScheme: options.iosUrlScheme,
    setReturnUrlSchemeOnAndroid: options.setReturnUrlSchemeOnAndroid,
    threeDSecure: options.threeDSecure,
    advancedFraudSignalsEnabled: options.advancedFraudSignalsEnabled,
    appInfo,
    async createRadarSession() {
      await installStripeClient(client);
      const stripe = TurboModuleRegistry.getEnforcing(
        'StripeSdk'
      ) as StripeNative;
      let result: RadarSessionResult | null;
      try {
        result = await stripe.createRadarSession();
      } catch (error) {
        throw stripeErrorFromNative(error);
      }
      if (result?.error) {
        throw stripeErrorFromNative(result);
      }
      if (typeof result?.id !== 'string' || result.id.length === 0) {
        throw new FailedError('Missing Radar session id');
      }
      return result.id;
    },
  };
  return Object.freeze(client);
}

export function StripeClientProvider({
  client,
  children,
}: {
  client: StripeClient;
  children: React.ReactNode;
}): React.ReactElement {
  useEffect(() => {
    installStripeClient(client).catch((error: unknown) => {
      console.error(error);
    });
  }, [client]);

  return (
    <StripeClientContext.Provider value={client}>
      {children}
    </StripeClientContext.Provider>
  );
}

export function useStripeClient(): StripeClient | null {
  return useContext(StripeClientContext);
}
