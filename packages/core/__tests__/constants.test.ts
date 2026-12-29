import { TurboModuleRegistry } from 'react-native';

describe('core constants', () => {
  const getConstants = jest.fn(() => ({
    API_VERSIONS: { CORE: '2020-03-02', ISSUING: 'issuing-1' },
    SYSTEM_INFO: {
      sdkVersion: '26.16.1',
      osVersion: '18.0',
      deviceType: 'iPhone',
      appName: 'Example',
      appVersion: '1.0.0',
      isNewArchitecture: true,
      reactNativeVersion: '0.82.0',
    },
  }));
  const handleURLCallbackNative = jest.fn(async () => true);
  const originalGetEnforcing = TurboModuleRegistry.getEnforcing;

  function mockNative() {
    jest.spyOn(TurboModuleRegistry, 'getEnforcing').mockImplementation(((
      name: string
    ) => {
      if (name === 'StripeCoreSdk') {
        return {
          getConstants,
          handleURLCallback: handleURLCallbackNative,
        };
      }
      return originalGetEnforcing(name);
    }) as typeof TurboModuleRegistry.getEnforcing);
  }

  beforeEach(() => {
    getConstants.mockClear();
    handleURLCallbackNative.mockClear();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('exports API versions and system info from core native', () => {
    jest.isolateModules(() => {
      const { Platform: IsolatedPlatform } = require('react-native');
      IsolatedPlatform.OS = 'ios';
      mockNative();
      const { API_VERSIONS, SYSTEM_INFO } = require('../src/constants');
      expect(API_VERSIONS.CORE).toBe('2020-03-02');
      expect(API_VERSIONS.ISSUING).toBe('issuing-1');
      expect(SYSTEM_INFO.sdkVersion).toBe('26.16.1');
      expect(SYSTEM_INFO.osVersion).toBe('18.0');
      expect(SYSTEM_INFO.deviceType).toBe('iPhone');
      expect(SYSTEM_INFO.appName).toBe('Example');
      expect(SYSTEM_INFO.appVersion).toBe('1.0.0');
      expect(SYSTEM_INFO.isNewArchitecture).toBe(true);
      expect(SYSTEM_INFO.reactNativeVersion).toBe('0.82.0');
      expect(getConstants).toHaveBeenCalledTimes(1);
      expect(API_VERSIONS.CORE).toBe('2020-03-02');
      expect(getConstants).toHaveBeenCalledTimes(1);
    });
  });

  it('returns empty constants on web', () => {
    jest.isolateModules(() => {
      const { Platform: IsolatedPlatform } = require('react-native');
      IsolatedPlatform.OS = 'web';
      mockNative();
      const { API_VERSIONS, SYSTEM_INFO } = require('../src/constants');
      expect(API_VERSIONS.CORE).toBe('');
      expect(API_VERSIONS.ISSUING).toBe('');
      expect(SYSTEM_INFO.sdkVersion).toBe('');
      expect(SYSTEM_INFO.isNewArchitecture).toBe(false);
      expect(getConstants).not.toHaveBeenCalled();
    });
  });

  it('handleURLCallback is false on Android and web', async () => {
    await jest.isolateModulesAsync(async () => {
      const { Platform: IsolatedPlatform } = require('react-native');
      IsolatedPlatform.OS = 'android';
      mockNative();
      const { handleURLCallback } = require('../src/constants');
      await expect(handleURLCallback('myapp://return')).resolves.toBe(false);
      expect(handleURLCallbackNative).not.toHaveBeenCalled();
    });

    await jest.isolateModulesAsync(async () => {
      const { Platform: IsolatedPlatform } = require('react-native');
      IsolatedPlatform.OS = 'web';
      mockNative();
      const { handleURLCallback } = require('../src/constants');
      await expect(handleURLCallback('myapp://return')).resolves.toBe(false);
      expect(handleURLCallbackNative).not.toHaveBeenCalled();
    });
  });

  it('handleURLCallback asks core native on iOS', async () => {
    await jest.isolateModulesAsync(async () => {
      const { Platform: IsolatedPlatform } = require('react-native');
      IsolatedPlatform.OS = 'ios';
      mockNative();
      const { handleURLCallback } = require('../src/constants');
      await expect(handleURLCallback('myapp://return')).resolves.toBe(true);
      expect(handleURLCallbackNative).toHaveBeenCalledWith('myapp://return');
    });
  });
});
