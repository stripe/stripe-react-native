import React, { useContext, useEffect, useRef, useState } from 'react';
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

const NESTED_CLIENT_WARN =
  'StripeClientProvider: a nested provider changes only the client useStripeClient() returns. Legacy @stripe/stripe-react-native hooks inside it return client_mismatch when their client differs from the process client. Imperative legacy imports (not called through a hook) still run on the process client.';

/** @internal */
export type LegacyClientMismatchError = {
  code: 'Failed';
  stripeErrorCode: 'client_mismatch';
  message: string;
};

const LEGACY_CLIENT_MISMATCH_MESSAGE =
  'This @stripe/stripe-react-native call is under a StripeClientProvider whose client is not the process client. Legacy calls always run on the process client: the client of the most recently mounted root StripeClientProvider, or of a later installStripeClient call. Use the product package API that takes a client, or move this call under the provider whose client is the process client.';

function createLegacyClientMismatchError(): LegacyClientMismatchError {
  return {
    code: 'Failed',
    stripeErrorCode: 'client_mismatch',
    message: LEGACY_CLIENT_MISMATCH_MESSAGE,
  };
}

export type ProcessClientComparison = 'match' | 'mismatch' | 'not_initialized';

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
};

export type StripeClient = {
  readonly publishableKey: string;
  readonly stripeAccountId?: string;
  readonly iosMerchantIdentifier?: string;
  readonly iosUrlScheme?: string;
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
  merchantIdentifier?: string;
  urlScheme?: string;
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

type StripeConfiguration = {
  threeDSecure?: ThreeDSecureConfiguration;
  advancedFraudSignalsEnabled?: boolean;
};

type NativeConfigureParams = {
  threeDSecureParams?: ThreeDSecureConfiguration;
  advancedFraudSignalsEnabled?: boolean;
};

type StripeNative = {
  initialise(params: NativeInitialiseParams): Promise<void>;
  configure(params: NativeConfigureParams): Promise<void>;
  createRadarSession(
    client: ReturnType<typeof resolveClientArgs>
  ): Promise<RadarSessionResult>;
};

type RootEntry = { client: StripeClient };

type StripeClientContextValue = {
  client: StripeClient;
  root: StripeClient;
  nested: boolean;
} | null;

const StripeClientContext = React.createContext<StripeClientContextValue>(null);

let didRegisterHeadlessTask = false;
let installedParams: NativeInitialiseParams | null = null;
let pendingParams: NativeInitialiseParams | null = null;
let switchingFrom: NativeInitialiseParams | null = null;
let onrampParams: NativeInitialiseParams | null = null;
let nativeTail: Promise<void> = Promise.resolve();
const mountedRoots: RootEntry[] = [];

function enqueueNative<T>(task: () => Promise<T>): Promise<T> {
  const run = nativeTail.then(task);
  nativeTail = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

function coreNative(): StripeNative {
  return TurboModuleRegistry.getEnforcing('StripeSdk') as StripeNative;
}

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
  if (client.iosUrlScheme !== undefined) {
    params.urlScheme = client.iosUrlScheme;
  }
  if (Platform.OS === 'ios' && client.iosMerchantIdentifier !== undefined) {
    params.merchantIdentifier = client.iosMerchantIdentifier;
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

async function performInstall(client: StripeClient): Promise<void> {
  if (Platform.OS === 'web') {
    throw new StripeWebUnsupportedError('createStripeClient');
  }

  const params = nativeParams(client);
  const onramp =
    Platform.OS === 'android'
      ? (TurboModuleRegistry.get('OnrampSdk') as StripeNative | null)
      : null;
  const coreCurrent = deepEqual(installedParams, params);
  const onrampCurrent = onramp === null || deepEqual(onrampParams, params);
  if (coreCurrent && onrampCurrent) {
    return;
  }

  if (Platform.OS === 'android' && !didRegisterHeadlessTask) {
    AppRegistry.registerHeadlessTask('StripeKeepJsAwakeTask', () => {
      return () => new Promise<void>(() => {});
    });
    didRegisterHeadlessTask = true;
  }

  if (!coreCurrent) {
    const previous = installedParams;
    switchingFrom = installedParams;
    pendingParams = params;
    installedParams = null;
    try {
      await coreNative().initialise(params);
    } catch (error) {
      installedParams = previous;
      throw stripeErrorFromNative(error);
    } finally {
      pendingParams = null;
      switchingFrom = null;
    }
    installedParams = params;
  }

  if (onramp && !onrampCurrent) {
    onrampParams = null;
    try {
      await onramp.initialise(params);
    } catch (error) {
      throw stripeErrorFromNative(error);
    }
    onrampParams = params;
  }
}

/**
 * Low-level. Replaces the process client in call order with other installs.
 * Prefer a root `StripeClientProvider`. Package code must not call this; pass
 * `resolveClientArgs(client)` with each native call. Mounting or unmounting a
 * root provider, or changing a root provider's client, installs the most
 * recently mounted root that is still mounted and replaces this install.
 */
export function installStripeClient(client: StripeClient): Promise<void> {
  if (Platform.OS === 'web') {
    return Promise.reject(new StripeWebUnsupportedError('createStripeClient'));
  }
  return enqueueNative(() => performInstall(client));
}

function syncProcessClientToRoots(): Promise<void> {
  return enqueueNative(async () => {
    const top = mountedRoots[mountedRoots.length - 1];
    if (top) {
      await performInstall(top.client);
    }
  });
}

async function performConfigure(config: StripeConfiguration): Promise<void> {
  const params: NativeConfigureParams = {};
  if (config.threeDSecure !== undefined) {
    params.threeDSecureParams = config.threeDSecure;
  }
  if (config.advancedFraudSignalsEnabled !== undefined) {
    params.advancedFraudSignalsEnabled = config.advancedFraudSignalsEnabled;
  }
  const stripe = coreNative();
  try {
    await stripe.configure(params);
  } catch (error) {
    throw stripeErrorFromNative(error);
  }
}

export async function configureStripe(
  config: StripeConfiguration
): Promise<void> {
  if (Platform.OS === 'web') {
    throw new StripeWebUnsupportedError('configureStripe');
  }
  return enqueueNative(() => performConfigure(config));
}

export function resolveClientArgs(client: StripeClient): {
  publishableKey: string;
  stripeAccountId?: string;
  merchantIdentifier?: string;
  urlScheme?: string;
} {
  const args: {
    publishableKey: string;
    stripeAccountId?: string;
    merchantIdentifier?: string;
    urlScheme?: string;
  } = {
    publishableKey: client.publishableKey,
  };
  if (client.stripeAccountId) {
    args.stripeAccountId = client.stripeAccountId;
  }
  if (Platform.OS === 'ios') {
    if (client.iosMerchantIdentifier) {
      args.merchantIdentifier = client.iosMerchantIdentifier;
    }
    if (client.iosUrlScheme) {
      args.urlScheme = client.iosUrlScheme;
    }
  }
  return args;
}

/**
 * @internal
 * `urlScheme` of the installed process client. Undefined when no client is
 * installed or the installed client has no `urlScheme`.
 */
export function installedClientUrlScheme(): string | undefined {
  return installedParams?.urlScheme;
}

/**
 * @internal
 * `urlScheme` of a core install that is in flight. Undefined when no install
 * is pending or the pending client has no `urlScheme`. While that install
 * runs, `installedClientUrlScheme` is unset.
 */
export function pendingClientUrlScheme(): string | undefined {
  return pendingParams?.urlScheme;
}

function stripeAccountForCompare(account?: string): string {
  return account ?? '';
}

function credentialsFromInstalled(params: NativeInitialiseParams): {
  publishableKey: string;
  stripeAccountId: string;
} {
  return {
    publishableKey: params.publishableKey,
    stripeAccountId: stripeAccountForCompare(params.stripeAccountId),
  };
}

function credentialsFromClient(client: StripeClient): {
  publishableKey: string;
  stripeAccountId: string;
} {
  const args = resolveClientArgs(client);
  return {
    publishableKey: args.publishableKey,
    stripeAccountId: stripeAccountForCompare(args.stripeAccountId),
  };
}

function sameProcessCredentials(
  client: StripeClient,
  params: NativeInitialiseParams
): boolean {
  const call = credentialsFromClient(client);
  const process = credentialsFromInstalled(params);
  return (
    call.publishableKey === process.publishableKey &&
    call.stripeAccountId === process.stripeAccountId
  );
}

/**
 * @internal
 * Compares a client with the installed process client on publishable key and
 * stripe account (nil equals empty). While a core install is in flight, the
 * client matches only when it matches the params being installed and the
 * params being replaced, or there were no params to replace.
 */
export function compareClientToProcessClient(
  client: StripeClient
): ProcessClientComparison {
  if (pendingParams !== null) {
    const matchesPending = sameProcessCredentials(client, pendingParams);
    const matchesSwitchingFrom =
      switchingFrom === null || sameProcessCredentials(client, switchingFrom);
    if (matchesPending && matchesSwitchingFrom) {
      return 'match';
    }
    return 'mismatch';
  }
  if (installedParams === null) {
    return 'not_initialized';
  }
  if (sameProcessCredentials(client, installedParams)) {
    return 'match';
  }
  return 'mismatch';
}

export function createStripeClient(options: StripeClientOptions): StripeClient {
  const appInfo = appInfoFromPackage();
  const client: StripeClient = {
    publishableKey: options.publishableKey,
    stripeAccountId: options.stripeAccountId,
    iosMerchantIdentifier: options.iosMerchantIdentifier,
    iosUrlScheme: options.iosUrlScheme,
    appInfo,
    async createRadarSession() {
      if (Platform.OS === 'web') {
        throw new StripeWebUnsupportedError('createRadarSession');
      }
      const stripe = coreNative();
      let result: RadarSessionResult | null;
      try {
        result = await stripe.createRadarSession(resolveClientArgs(client));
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
  threeDSecure,
  advancedFraudSignalsEnabled,
  children,
}: {
  client: StripeClient;
  children: React.ReactNode;
} & StripeConfiguration): React.ReactElement {
  const parent = useContext(StripeClientContext);
  const isRoot = parent === null;
  const rootClient = isRoot ? client : parent.root;
  const contextValue = React.useMemo(
    () => ({
      client,
      root: rootClient,
      nested: !isRoot,
    }),
    [client, rootClient, isRoot]
  );
  const [ready, setReady] = useState(() => !isRoot || Platform.OS === 'web');
  const applied = useRef<StripeConfiguration | null>(null);
  const warnedNested = useRef(false);
  const warnedNestedClient = useRef(false);
  const rootEntry = useRef<RootEntry | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    const config: StripeConfiguration = {};
    if (threeDSecure !== undefined) {
      config.threeDSecure = threeDSecure;
    }
    if (advancedFraudSignalsEnabled !== undefined) {
      config.advancedFraudSignalsEnabled = advancedFraudSignalsEnabled;
    }
    const given = Object.keys(config);
    if (given.length === 0) {
      return;
    }
    if (!isRoot) {
      if (__DEV__ && !warnedNested.current) {
        warnedNested.current = true;
        console.error(
          `StripeClientProvider ignores ${given.join(' and ')} on a nested provider; only the root StripeClientProvider applies them.`
        );
      }
      return;
    }
    if (deepEqual(applied.current, config)) {
      return;
    }
    applied.current = config;
    configureStripe(config).catch((error: unknown) => {
      applied.current = null;
      console.error(error);
    });
    // `client` is a dependency so that a failed configure is retried when the next client installs.
  }, [isRoot, threeDSecure, advancedFraudSignalsEnabled, client]);

  useEffect(() => {
    if (!isRoot) {
      return;
    }
    const entry: RootEntry = { client };
    rootEntry.current = entry;
    mountedRoots.push(entry);
    syncProcessClientToRoots()
      .catch((error: unknown) => {
        console.error(error);
      })
      .finally(() => {
        if (mounted.current) {
          setReady(true);
        }
      });
    return () => {
      const remaining = mountedRoots.filter((root) => root !== entry);
      mountedRoots.length = 0;
      mountedRoots.push(...remaining);
      rootEntry.current = null;
      syncProcessClientToRoots().catch((error: unknown) => {
        console.error(error);
      });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Effect B owns client updates
  }, [isRoot]);

  useEffect(() => {
    if (!isRoot) {
      return;
    }
    const entry = rootEntry.current;
    if (entry && entry.client !== client) {
      entry.client = client;
      syncProcessClientToRoots().catch((error: unknown) => {
        console.error(error);
      });
    }
  }, [isRoot, client]);

  useEffect(() => {
    if (isRoot) {
      return;
    }
    if (!__DEV__ || warnedNestedClient.current) {
      return;
    }
    const nested = credentialsFromClient(client);
    const root = credentialsFromClient(rootClient);
    if (
      nested.publishableKey !== root.publishableKey ||
      nested.stripeAccountId !== root.stripeAccountId
    ) {
      warnedNestedClient.current = true;
      console.warn(NESTED_CLIENT_WARN);
    }
  }, [isRoot, client, rootClient]);

  return (
    <StripeClientContext.Provider value={contextValue}>
      {ready ? children : null}
    </StripeClientContext.Provider>
  );
}

export function useStripeClient(): StripeClient | null {
  return useContext(StripeClientContext)?.client ?? null;
}

/**
 * @internal
 * Guards legacy hook and component call sites under any provider whose client
 * is not the process client: a nested provider, a sibling root that is not
 * the most recently mounted root, or any provider after a later
 * `installStripeClient` call installed a different client. Under any provider
 * before any client is installed, the guard passes and native reports not
 * initialised. Imperative `functions.ts` exports stay on the silent path and
 * must not use this hook.
 */
export function useLegacyClientGuard(): {
  check(): LegacyClientMismatchError | null;
} {
  const value = useContext(StripeClientContext);
  const check = React.useCallback((): LegacyClientMismatchError | null => {
    if (!value) {
      return null;
    }
    const comparison = compareClientToProcessClient(value.client);
    if (comparison === 'match' || comparison === 'not_initialized') {
      return null;
    }
    return createLegacyClientMismatchError();
  }, [value]);
  return { check };
}
