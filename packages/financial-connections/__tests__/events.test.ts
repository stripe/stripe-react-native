import {
  NativeEventEmitter,
  Platform,
  TurboModuleRegistry,
} from 'react-native';
import { subscribeFinancialConnectionsEvents } from '../src/native';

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

  subscribeFinancialConnectionsEvents(jest.fn());

  expect(getEnforcing).toHaveBeenCalledWith('StripeFinancialConnections');
  expect(getEnforcing).toHaveBeenCalledTimes(1);
  expect(addListener).toHaveBeenCalledWith(
    'onFinancialConnectionsEvent',
    expect.any(Function)
  );
});
