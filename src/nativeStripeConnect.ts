import { TurboModuleRegistry } from 'react-native';
// The connect package does not export this Spec. Root types the TurboModule
// with it so native calls stay checked.
// eslint-disable-next-line import/no-relative-packages
import type { Spec } from '../packages/connect/src/specs/NativeStripeConnectModule';

/**
 * Root JS calls the Connect TurboModule directly. The connect package does
 * not export this module, so the lookup stays internal to the root package.
 */
export default TurboModuleRegistry.getEnforcing<Spec>('StripeConnect');
