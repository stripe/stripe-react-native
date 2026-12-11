const mockConstants = {
  API_VERSIONS: { CORE: '2024-06-20', ISSUING: 'issuing-test' },
  SYSTEM_INFO: {
    sdkVersion: '26.16.1',
    osVersion: '18.0',
    deviceType: 'iPhone',
    appName: 'Example',
    appVersion: '1.0.0',
    isNewArchitecture: true,
    reactNativeVersion: '0.82.0',
  },
};

const mockGetConstants = jest.fn(() => mockConstants);

jest.mock('../specs/NativeStripeSdkModule', () => ({
  __esModule: true,
  default: {
    getConstants: () => mockGetConstants(),
  },
}));

describe('Constants', () => {
  it('does not call getConstants on import, then reads each value once', () => {
    jest.isolateModules(() => {
      mockGetConstants.mockClear();
      const { Constants } = require('../functions');

      expect(mockGetConstants).not.toHaveBeenCalled();
      expect(Constants.API_VERSIONS).toEqual(mockConstants.API_VERSIONS);
      expect(Constants.SYSTEM_INFO).toEqual(mockConstants.SYSTEM_INFO);
      expect(mockGetConstants).toHaveBeenCalledTimes(1);

      expect(Constants.API_VERSIONS.CORE).toBe('2024-06-20');
      expect(Constants.SYSTEM_INFO.sdkVersion).toBe('26.16.1');
      expect(mockGetConstants).toHaveBeenCalledTimes(1);
    });
  });
});
