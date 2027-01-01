import {
  DeviceEventEmitter,
  NativeEventEmitter,
  Platform,
  TurboModuleRegistry,
} from 'react-native';
import { addCustomerSheetListener } from '../src/customerSheetEvents';

describe('addCustomerSheetListener', () => {
  const original = Platform.OS;

  afterEach(() => {
    Platform.OS = original;
    jest.restoreAllMocks();
  });

  it('listens on StripeSdk on iOS', () => {
    const addListener = jest.fn(() => ({ remove: jest.fn() }));
    Platform.OS = 'ios';
    jest
      .spyOn(TurboModuleRegistry, 'getEnforcing')
      .mockReturnValue({} as never);
    jest
      .spyOn(NativeEventEmitter.prototype, 'addListener')
      .mockImplementation(addListener as never);

    addCustomerSheetListener(
      'onCustomerAdapterFetchPaymentMethodsCallback',
      () => undefined
    );

    expect(TurboModuleRegistry.getEnforcing).toHaveBeenCalledWith('StripeSdk');
    expect(addListener).toHaveBeenCalled();
  });

  it('listens on DeviceEventEmitter on Android', () => {
    const addListener = jest.fn(() => ({ remove: jest.fn() }));
    Platform.OS = 'android';
    jest
      .spyOn(DeviceEventEmitter, 'addListener')
      .mockImplementation(addListener as never);

    addCustomerSheetListener(
      'onCustomerAdapterFetchPaymentMethodsCallback',
      () => undefined
    );

    expect(addListener).toHaveBeenCalledWith(
      'onCustomerAdapterFetchPaymentMethodsCallback',
      expect.any(Function)
    );
  });
});
