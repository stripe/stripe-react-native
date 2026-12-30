import type NativeStripePaymentsModuleType from './specs/NativeStripePaymentsModule';
import * as PaymentIntent from './types/paymentIntent';

export { PaymentIntent };

// The spec calls TurboModuleRegistry.getEnforcing at module scope. A direct
// re-export would run that for every import of this entry, before tests can
// install their registry spy. Resolve the module on first property access.
function loadNativeStripePaymentsModule(): typeof NativeStripePaymentsModuleType {
  const loaded = require('./specs/NativeStripePaymentsModule') as {
    default: typeof NativeStripePaymentsModuleType;
  };
  return loaded.default;
}

export const NativeStripePaymentsModule: typeof NativeStripePaymentsModuleType =
  new Proxy({} as typeof NativeStripePaymentsModuleType, {
    get(_target, property, _receiver) {
      const actual = loadNativeStripePaymentsModule();
      return Reflect.get(actual, property, actual);
    },
    set(_target, property, value, _receiver) {
      const actual = loadNativeStripePaymentsModule();
      return Reflect.set(actual, property, value, actual);
    },
    has(_target, property) {
      return Reflect.has(loadNativeStripePaymentsModule(), property);
    },
    ownKeys() {
      return Reflect.ownKeys(loadNativeStripePaymentsModule());
    },
    getOwnPropertyDescriptor(_target, property) {
      const descriptor = Reflect.getOwnPropertyDescriptor(
        loadNativeStripePaymentsModule(),
        property
      );
      if (descriptor && !descriptor.configurable) {
        return { ...descriptor, configurable: true };
      }
      return descriptor;
    },
  });
