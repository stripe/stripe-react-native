import { useEffect, type ComponentType } from 'react';

export type * from './NativeConnectInlineHost';

function unsupported(name: string): ComponentType {
  const Unsupported = (): null => {
    useEffect(() => {
      throw new Error(`${name} is not supported on web.`);
    }, []);
    return null;
  };
  Unsupported.displayName = name;
  return Unsupported;
}

const webCommands = new Proxy(
  {},
  {
    get(_target, prop) {
      return () => {
        throw new Error(
          `StripeConnectInlineHost.${String(prop)} is not supported on web.`
        );
      };
    },
  }
);

export { webCommands as Commands };
export default unsupported('StripeConnectInlineHost');
