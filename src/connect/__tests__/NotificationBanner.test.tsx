import { mockCreateNativeStripeSdkMock } from '../testUtils';

jest.mock('../../nativeStripePayments', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('../../specs/NativeStripeSdkModule', () =>
  mockCreateNativeStripeSdkMock()
);

jest.mock('../../specs/NativeOnrampSdkModule', () => ({
  __esModule: true,
  default: { addListener: jest.fn(), removeListeners: jest.fn() },
}));

describe('ConnectNotificationBanner', () => {
  it('is exported from the package entry point', () => {
    const packageExports = jest.requireActual('../../index');

    expect(typeof packageExports.ConnectNotificationBanner).toBe('function');
  });
});
