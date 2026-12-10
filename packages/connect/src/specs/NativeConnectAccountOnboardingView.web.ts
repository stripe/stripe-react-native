import { useEffect, type ComponentType } from 'react';

export type * from './NativeConnectAccountOnboardingView';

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

export default unsupported('ConnectAccountOnboardingView');
