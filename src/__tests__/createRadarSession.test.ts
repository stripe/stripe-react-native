import { Platform } from 'react-native';
import { createRadarSession } from '../functions';
import { StripeWebUnsupportedError } from '../specs/webUnsupported';

const mockCreateRadarSession = jest.fn(async (_client: null) => ({
  id: 'rse_legacy',
}));

jest.mock(
  '@stripe/react-native-core/src/specs/NativeStripeCoreSdkModule',
  () => ({
    __esModule: true,
    default: {
      createRadarSession: (client: null) => mockCreateRadarSession(client),
    },
  })
);

jest.mock('../specs/NativeStripeSdkModule', () => ({
  __esModule: true,
  default: {
    getConstants: () => ({
      API_VERSIONS: { CORE: '', ISSUING: '' },
      SYSTEM_INFO: {
        sdkVersion: '',
        osVersion: '',
        deviceType: '',
        appName: '',
        appVersion: '',
        isNewArchitecture: true,
        reactNativeVersion: '',
      },
    }),
  },
}));

const originalPlatform = Platform.OS;

beforeEach(() => {
  Platform.OS = 'ios';
  mockCreateRadarSession.mockReset();
  mockCreateRadarSession.mockResolvedValue({ id: 'rse_legacy' });
});

afterEach(() => {
  Platform.OS = originalPlatform;
  jest.restoreAllMocks();
});

it('returns the session from the StripeSdk module', async () => {
  await expect(createRadarSession()).resolves.toEqual({ id: 'rse_legacy' });
  await expect(createRadarSession()).resolves.toEqual({ id: 'rse_legacy' });
  expect(mockCreateRadarSession).toHaveBeenCalledTimes(2);
  expect(mockCreateRadarSession).toHaveBeenCalledWith(null);
});

it('throws the web unsupported error without calling native Stripe', async () => {
  Platform.OS = 'web';

  await expect(createRadarSession()).rejects.toBeInstanceOf(
    StripeWebUnsupportedError
  );
  await expect(createRadarSession()).rejects.toThrow(
    '@stripe/stripe-react-native: StripeSdk.createRadarSession() is not supported on web. The Stripe React Native SDK supports iOS and Android only.'
  );
  expect(mockCreateRadarSession).not.toHaveBeenCalled();
});
