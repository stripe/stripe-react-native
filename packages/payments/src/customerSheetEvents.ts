import {
  DeviceEventEmitter,
  NativeEventEmitter,
  Platform,
  TurboModuleRegistry,
  type EventSubscription,
} from 'react-native';

type CompatEventEmitter = {
  addListener(
    eventType: string,
    listener: (...args: any[]) => unknown
  ): EventSubscription;
};

function customerSheetEmitter(): CompatEventEmitter {
  if (Platform.OS === 'ios') {
    // Customer Sheet events are sent by the root StripeSdk module. The payments
    // module lists no supported events.
    return new NativeEventEmitter(
      TurboModuleRegistry.getEnforcing('StripeSdk') as never
    ) as unknown as CompatEventEmitter;
  }
  return DeviceEventEmitter;
}

export function addCustomerSheetListener(
  eventType: string,
  listener: (event: Record<string, unknown>) => unknown
): EventSubscription {
  return customerSheetEmitter().addListener(eventType, listener);
}
