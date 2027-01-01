import { unsupportedModule } from './specs/webUnsupported';
// eslint-disable-next-line import/no-relative-packages
import type { Spec } from '../packages/connect/src/specs/NativeStripeConnectModule';

const unsupported = unsupportedModule<Spec>('StripeConnect');

export default new Proxy(unsupported, {
  get(target, prop, receiver) {
    if (prop === 'getConstants') return () => ({});
    return Reflect.get(target, prop, receiver);
  },
}) as Spec;
