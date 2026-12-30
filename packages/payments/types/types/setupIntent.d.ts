import type { NextAction } from './nextAction';
import type {
  ConfirmOptions as PaymentIntentConfirmOptions,
  ConfirmParams as PaymentIntentConfirmParams,
  LastPaymentError,
} from './paymentIntent';
import type * as PaymentMethod from './paymentMethod';
export type ConfirmParams = PaymentIntentConfirmParams;
export type ConfirmOptions = PaymentIntentConfirmOptions;
export interface Result {
  id: string;
  clientSecret: string;
  lastSetupError: LastPaymentError | null;
  /** The UNIX timestamp (in milliseconds) of the date this Setup Intent was created. */
  created: string | null;
  livemode: boolean;
  /** @deprecated Use paymentMethod.id instead. */
  paymentMethodId: string | null;
  paymentMethod: PaymentMethod.Result | null;
  status: Status;
  paymentMethodTypes: PaymentMethod.Type[];
  usage: FutureUsage;
  description: string | null;
  nextAction: NextAction | null;
}
export type FutureUsage =
  | 'Unknown'
  | 'None'
  | 'OnSession'
  | 'OffSession'
  | 'OneTime';
export declare enum Status {
  Succeeded = 'Succeeded',
  RequiresPaymentMethod = 'RequiresPaymentMethod',
  RequiresConfirmation = 'RequiresConfirmation',
  Canceled = 'Canceled',
  Processing = 'Processing',
  RequiresAction = 'RequiresAction',
  Unknown = 'Unknown',
}
