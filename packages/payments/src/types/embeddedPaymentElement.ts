import type { StripeClient, StripeError } from '@stripe/react-native-core';
import type { BillingDetails } from './common';
import type * as OldPaymentSheet from './paymentSheetTypes';
import type { IntentConfiguration, UpdateResult } from './paymentSheet';

export type { IntentConfiguration, UpdateResult };

export type PaymentOptionDisplayData = {
  label: string;
  image: string;
  paymentMethodType: string;
  mandateHTML?: string;
  billingDetails?: BillingDetails;
};

export type EmbeddedFormSheetAction =
  | {
      type: 'confirm';
      onFormSheetConfirmComplete?: (
        result: EmbeddedPaymentElementResult
      ) => void;
    }
  | { type: 'continue' };

export type EmbeddedRowSelectionBehavior =
  | { type: 'default' }
  | {
      type: 'immediateAction';
      onSelectPaymentOption?: () => void;
    };

type SharedEmbeddedOptions = Omit<
  OldPaymentSheet.SetupParamsBase,
  'customFlow' | 'applePay'
> & {
  applePay?: Omit<OldPaymentSheet.ApplePayParams, 'setOrderTracking'>;
  formSheetAction?: EmbeddedFormSheetAction;
  rowSelectionBehavior?: EmbeddedRowSelectionBehavior;
  embeddedViewDisplaysMandateText?: boolean;
  onPaymentOptionChange?: (option: PaymentOptionDisplayData | null) => void;
};

/**
 * Options for `createEmbeddedPaymentElement`. Embedded Payment Element uses a
 * deferred intent: pass `intent` with `onConfirm`.
 */
export type CreateEmbeddedPaymentElementOptions = SharedEmbeddedOptions & {
  intent: IntentConfiguration;
};

export type EmbeddedPaymentElementResult =
  | { status: 'completed' }
  | { status: 'canceled' }
  | { status: 'failed'; error: StripeError };

export type EmbeddedPaymentElementControllerStatus =
  | 'ready'
  | 'confirming'
  | 'destroyed';

/**
 * Headless controller for an Embedded Payment Element.
 * On Android the element loads when `EmbeddedPaymentElementView` mounts, so
 * `createEmbeddedPaymentElement` returns before that load finishes.
 */
export interface EmbeddedPaymentElementController {
  readonly status: EmbeddedPaymentElementControllerStatus;
  readonly paymentOption: PaymentOptionDisplayData | null;
  confirm(): Promise<EmbeddedPaymentElementResult>;
  update(patch?: Partial<IntentConfiguration>): Promise<UpdateResult>;
  clear(): Promise<void>;
  destroy(): Promise<void>;
}

export type EmbeddedPaymentElementHookStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'confirming'
  | 'error';

/**
 * Options for `useEmbeddedPaymentElement`. `getConfiguration` builds the
 * create options on mount and on `reload()`.
 */
export type UseEmbeddedPaymentElementOptions = {
  getConfiguration: () => Promise<CreateEmbeddedPaymentElementOptions>;
  client?: StripeClient;
  enabled?: boolean;
};
