export declare const API_VERSIONS: {
  readonly CORE: string;
  readonly ISSUING: string;
};

export declare const SYSTEM_INFO: {
  readonly sdkVersion: string;
  readonly osVersion: string;
  readonly deviceType: string;
  readonly appName: string;
  readonly appVersion: string;
  readonly isNewArchitecture: boolean;
  readonly reactNativeVersion: string;
};

export declare function handleURLCallback(url: string): Promise<boolean>;
