import { unsupportedModule } from './specs/webUnsupported';

export default unsupportedModule<Record<string, (...args: never[]) => unknown>>(
  'StripePayments'
);
