import { TurboModuleRegistry } from 'react-native';
import type { NativeStripePaymentsModuleSpec } from '@stripe/react-native-payments/rootTypes';

/**
 * Root JS calls the payments TurboModule directly. The payments package does
 * not export this module, so the lookup stays internal to the root package.
 */
export default TurboModuleRegistry.getEnforcing<NativeStripePaymentsModuleSpec>(
  'StripePayments'
);
