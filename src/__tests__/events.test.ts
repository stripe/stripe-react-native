import {
  NativeEventEmitter,
  Platform,
  TurboModuleRegistry,
} from 'react-native';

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

const originalPlatform = Platform.OS;

afterEach(() => {
  Platform.OS = originalPlatform;
  jest.restoreAllMocks();
});

it('registers financial connections listeners on the financial connections module', () => {
  Platform.OS = 'ios';
  const financialConnections = {
    addListener: jest.fn(),
    removeListeners: jest.fn(),
  };
  const getEnforcing = jest
    .spyOn(TurboModuleRegistry, 'getEnforcing')
    .mockImplementation(((name: string) => {
      if (name === 'StripeFinancialConnections') {
        return financialConnections;
      }
      throw new Error(`unexpected module ${name}`);
    }) as typeof TurboModuleRegistry.getEnforcing);
  const addListener = jest.fn(() => ({ remove: jest.fn() }));
  jest
    .spyOn(NativeEventEmitter.prototype, 'addListener')
    .mockImplementation(
      addListener as unknown as typeof NativeEventEmitter.prototype.addListener
    );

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

  const { subscribeFinancialConnectionsEvents } =
    require('@stripe/react-native-financial-connections/src/native') as typeof import('../../packages/financial-connections/src/native');
  subscribeFinancialConnectionsEvents(jest.fn());

  expect(getEnforcing).toHaveBeenCalledWith('StripeFinancialConnections');
  expect(addListener).toHaveBeenCalledWith(
    'onFinancialConnectionsEvent',
    expect.any(Function)
  );
  expect(unextracted.addListener).not.toHaveBeenCalled();
  expect(payments.addListener).not.toHaveBeenCalled();
});
