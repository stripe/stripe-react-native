import { Platform, TurboModuleRegistry } from 'react-native';

import type { Spec } from './specs/NativeStripeCoreSdkModule';

type CoreConstants = ReturnType<Spec['getConstants']>;

const emptyConstants: CoreConstants = {
  API_VERSIONS: { CORE: '', ISSUING: '' },
  SYSTEM_INFO: {
    sdkVersion: '',
    osVersion: '',
    deviceType: '',
    appName: '',
    appVersion: '',
    isNewArchitecture: false,
    reactNativeVersion: '',
  },
};

let memoized: CoreConstants | null = null;

function coreConstants(): CoreConstants {
  if (memoized) {
    return memoized;
  }
  if (Platform.OS === 'web') {
    memoized = emptyConstants;
    return memoized;
  }
  const native = TurboModuleRegistry.getEnforcing('StripeCoreSdk') as Spec;
  memoized = native.getConstants();
  return memoized;
}

export const API_VERSIONS = Object.freeze({
  get CORE() {
    return coreConstants().API_VERSIONS.CORE;
  },
  get ISSUING() {
    return coreConstants().API_VERSIONS.ISSUING;
  },
});

export const SYSTEM_INFO = Object.freeze({
  get sdkVersion() {
    return coreConstants().SYSTEM_INFO.sdkVersion;
  },
  get osVersion() {
    return coreConstants().SYSTEM_INFO.osVersion;
  },
  get deviceType() {
    return coreConstants().SYSTEM_INFO.deviceType;
  },
  get appName() {
    return coreConstants().SYSTEM_INFO.appName;
  },
  get appVersion() {
    return coreConstants().SYSTEM_INFO.appVersion;
  },
  get isNewArchitecture() {
    return coreConstants().SYSTEM_INFO.isNewArchitecture;
  },
  get reactNativeVersion() {
    return coreConstants().SYSTEM_INFO.reactNativeVersion;
  },
});

export async function handleURLCallback(url: string): Promise<boolean> {
  if (Platform.OS !== 'ios') {
    return false;
  }
  const native = TurboModuleRegistry.getEnforcing('StripeCoreSdk') as Spec;
  return native.handleURLCallback(url);
}
