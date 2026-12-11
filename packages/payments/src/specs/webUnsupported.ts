import { useEffect, type ComponentType } from 'react';
import { StripeWebUnsupportedError } from '@stripe/react-native-core';

/** A native module stand-in whose every method throws when called. */
export function unsupportedModule<T extends object>(name: string): T {
  return new Proxy({} as T, {
    get(_target, prop) {
      if (
        typeof prop === 'symbol' ||
        prop === '__esModule' ||
        prop === 'then'
      ) {
        return undefined;
      }
      return () => {
        throw new StripeWebUnsupportedError(`${name}.${String(prop)}()`);
      };
    },
  });
}

/** A native component stand-in that throws when it renders. */
export function unsupportedComponent<P = object>(
  name: string
): ComponentType<P> {
  const Unsupported = (): null => {
    useEffect(() => {
      throw new StripeWebUnsupportedError(`<${name}>`);
    }, []);
    return null;
  };
  Unsupported.displayName = `${name}(web unsupported)`;
  return Unsupported;
}
