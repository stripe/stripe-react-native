import { Platform } from 'react-native';

jest.mock('../specs/NativeStripeSdkModule', () => ({
  __esModule: true,
  default: {
    addListener: jest.fn(),
    removeListeners: jest.fn(),
  },
}));

jest.mock('@stripe/react-native-payments', () => ({
  __esModule: true,
  NativeStripePaymentsModule: {
    addListener: jest.fn(),
    removeListeners: jest.fn(),
  },
}));

jest.mock('../specs/NativeOnrampSdkModule', () => ({
  __esModule: true,
  default: {
    addListener: jest.fn(),
    removeListeners: jest.fn(),
  },
}));

const originalPlatform = Platform.OS;

afterEach(() => {
  Platform.OS = originalPlatform;
});

it('registers financial connections listeners on the unextracted module', () => {
  Platform.OS = 'ios';

  jest.isolateModules(() => {
    const unextracted = (
      require('../specs/NativeStripeSdkModule') as {
        default: { addListener: jest.Mock };
      }
    ).default;
    const payments = (
      require('@stripe/react-native-payments') as {
        NativeStripePaymentsModule: { addListener: jest.Mock };
      }
    ).NativeStripePaymentsModule;
    unextracted.addListener.mockClear();
    payments.addListener.mockClear();

    const { addListener } = require('../events') as typeof import('../events');
    addListener('onFinancialConnectionsEvent', jest.fn());

    expect(unextracted.addListener).toHaveBeenCalledTimes(1);
    expect(unextracted.addListener).toHaveBeenCalledWith(
      'onFinancialConnectionsEvent'
    );
    expect(payments.addListener).not.toHaveBeenCalled();
  });
});
