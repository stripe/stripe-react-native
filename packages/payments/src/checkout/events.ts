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

function checkoutEmitter(): CompatEventEmitter {
  if (Platform.OS === 'ios') {
    // Checkout events are sent by the root StripeSdk module. The payments
    // module lists no supported events.
    return new NativeEventEmitter(
      TurboModuleRegistry.getEnforcing('StripeSdk') as never
    ) as unknown as CompatEventEmitter;
  }
  return DeviceEventEmitter;
}

/** Creates identifiers for controllers and server-update operations. */
export function createCheckoutBridgeId(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(
    /[xy]/g,
    (character) => {
      const random = Math.floor(Math.random() * 16);
      return (character === 'x' ? random : (random % 4) + 8).toString(16);
    }
  );
}

/** Listens only to snapshots from this controller. */
export function addCheckoutControllerListener(
  controllerId: string,
  listener: (update: {
    controllerId: string;
    status: string;
    session: unknown;
  }) => void
) {
  return checkoutEmitter().addListener(
    'checkoutControllerDidUpdate',
    (update) => {
      if (
        update != null &&
        typeof update === 'object' &&
        (update as { controllerId?: unknown }).controllerId === controllerId
      ) {
        listener(
          update as { controllerId: string; status: string; session: unknown }
        );
      }
    }
  );
}

/** Forwards a native server-update request for this controller. */
export function addCheckoutServerUpdateListener(
  listener: (event: { controllerId: string; operationId: string }) => void
) {
  return checkoutEmitter().addListener(
    'checkoutServerUpdateRequested',
    (event) => {
      if (
        event != null &&
        typeof event === 'object' &&
        typeof (event as { controllerId?: unknown }).controllerId ===
          'string' &&
        typeof (event as { operationId?: unknown }).operationId === 'string'
      ) {
        listener(event as { controllerId: string; operationId: string });
      }
    }
  );
}

/** Forwards Express Checkout payment results only to their owning controller. */
export function addCheckoutExpressResultListener(
  controllerId: string,
  listener: (result: unknown) => void
) {
  return checkoutEmitter().addListener(
    'checkoutExpressCheckoutDidComplete',
    (event) => {
      if (
        event != null &&
        typeof event === 'object' &&
        (event as { controllerId?: unknown }).controllerId === controllerId
      ) {
        listener((event as { result?: unknown }).result);
      }
    }
  );
}
