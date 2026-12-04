import type { StripeClient } from '@stripe/react-native-core';
import type {
  CustomPaymentMethodResult,
  IntentConfiguration,
  PaymentOptionDisplayData,
  UpdateResult,
} from './paymentSheet';

export type { PaymentOptionDisplayData, UpdateResult };

export type EmbeddedPaymentElementResult =
  | { status: 'completed' }
  | { status: 'canceled' }
  | { status: 'failed'; error: Error };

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
  | { type: 'immediateAction'; onSelectPaymentOption?: () => void };

export type EmbeddedPaymentElementLifecycle =
  | 'ready'
  | 'confirming'
  | 'destroyed';

export type EmbeddedPaymentElementController = {
  readonly status: EmbeddedPaymentElementLifecycle;
  readonly paymentOption?: PaymentOptionDisplayData;
  confirm(): Promise<EmbeddedPaymentElementResult>;
  update(patch?: Partial<IntentConfiguration>): Promise<UpdateResult>;
  clear(): Promise<void>;
  destroy(): Promise<void>;
};

export type CreateEmbeddedPaymentElementOptions = {
  merchantDisplayName: string;
  intent: IntentConfiguration;
  returnURL?: string;
  customerId?: string;
  customerEphemeralKeySecret?: string;
  customerSessionClientSecret?: string;
  appearance?: Record<string, unknown>;
  applePay?: {
    merchantCountryCode?: string;
    setOrderTracking?: (
      completion: (
        orderTypeIdentifier: string,
        orderIdentifier: string,
        webServiceUrl: string,
        authenticationToken: string
      ) => void
    ) => void;
  } & Record<string, unknown>;
  googlePay?: Record<string, unknown>;
  customPaymentMethodConfiguration?: {
    confirmCustomPaymentMethodCallback?: (
      customPaymentMethod: Record<string, unknown>,
      billingDetails: Record<string, unknown> | null,
      resultHandler: (result: CustomPaymentMethodResult) => void
    ) => void;
  } & Record<string, unknown>;
  formSheetAction?: EmbeddedFormSheetAction;
  rowSelectionBehavior?: EmbeddedRowSelectionBehavior;
  embeddedViewDisplaysMandateText?: boolean;
  onPaymentOptionChange?: (option: PaymentOptionDisplayData | null) => void;
} & Record<string, unknown>;

export type UseEmbeddedPaymentElementOptions = {
  client?: StripeClient;
  enabled?: boolean;
  getConfiguration: () => Promise<CreateEmbeddedPaymentElementOptions>;
};

export type EmbeddedPaymentElementHookStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'confirming'
  | 'error';

export type UseEmbeddedPaymentElementResult = {
  status: EmbeddedPaymentElementHookStatus;
  paymentOption?: PaymentOptionDisplayData;
  error: Error | null;
  confirm: () => Promise<EmbeddedPaymentElementResult>;
  update: (patch?: Partial<IntentConfiguration>) => Promise<UpdateResult>;
  clear: () => Promise<void>;
  reload: () => Promise<void>;
  controller: EmbeddedPaymentElementController | null;
};
