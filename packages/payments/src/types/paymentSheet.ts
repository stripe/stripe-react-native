import type { StripeClient } from '@stripe/react-native-core';
import type { FutureUsage } from './paymentIntent';
import type { Result as PaymentMethodResult } from './paymentMethod';

export type PaymentOptionDisplayData = {
  label: string;
  image: string;
  billingDetails?: Record<string, unknown>;
  paymentMethodType?: string;
  mandateHTML?: string;
};

export type PaymentSheetResult =
  | { status: 'selected'; paymentOption: PaymentOptionDisplayData }
  | { status: 'completed' }
  | { status: 'canceled' }
  | { status: 'failed'; error: Error };

export type UpdateResult = 'succeeded' | 'canceled' | 'failed';

export type PresentPaymentSheetOptions = {
  timeout?: number;
};

export type PaymentSheetLifecycle = 'ready' | 'presenting' | 'destroyed';

export type IntentCreationCallbackParams =
  | { clientSecret: string; error?: never }
  | {
      clientSecret?: never;
      error: { code: 'Failed'; message: string; localizedMessage?: string };
    };

export type ConfirmHandler = (
  paymentMethod: PaymentMethodResult,
  shouldSavePaymentMethod: boolean,
  intentCreationCallback: (result: IntentCreationCallbackParams) => void
) => void;

export type ConfirmationTokenConfirmHandler = (
  confirmationToken: Record<string, unknown>,
  intentCreationCallback: (result: IntentCreationCallbackParams) => void
) => void;

type PaymentMethodEvent = {
  type: 'paymentMethod';
  paymentMethod: PaymentMethodResult;
  shouldSavePaymentMethod: boolean;
};

type ConfirmationTokenEvent = {
  type: 'confirmationToken';
  confirmationToken: Record<string, unknown>;
};

export type OnConfirm = (
  event: PaymentMethodEvent | ConfirmationTokenEvent
) => Promise<{ clientSecret: string }>;

export type CaptureMethod = 'Automatic' | 'Manual' | 'AutomaticAsync';

export type PaymentMethodOptions = {
  setupFutureUsageValues: {
    [key: string]: FutureUsage;
  };
};

export type PaymentMode = {
  type: 'payment';
  amount: number;
  currencyCode: string;
  setupFutureUsage?: FutureUsage;
  captureMethod: CaptureMethod;
  paymentMethodOptions?: PaymentMethodOptions;
};

export type SetupMode = {
  type: 'setup';
  currencyCode?: string;
  setupFutureUsage: FutureUsage;
};

export type IntentMode = PaymentMode | SetupMode;

export type IntentConfiguration = {
  mode: IntentMode;
  onConfirm?: OnConfirm;
  confirmHandler?: ConfirmHandler;
  confirmationTokenConfirmHandler?: ConfirmationTokenConfirmHandler;
  paymentMethodTypes?: string[];
  onBehalfOf?: string;
};

export type CustomPaymentMethodResult = {
  status: 'completed' | 'canceled' | 'failed';
  error?: string;
};

export type CreatePaymentSheetOptions = {
  merchantDisplayName: string;
  paymentIntentClientSecret?: string;
  setupIntentClientSecret?: string;
  intent?: IntentConfiguration;
  returnURL?: string;
  customerId?: string;
  customerEphemeralKeySecret?: string;
  customerSessionClientSecret?: string;
  paymentMethodLayout?: 'Horizontal' | 'Vertical' | 'Automatic';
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
};

export type PaymentSheetController = {
  readonly status: PaymentSheetLifecycle;
  present(options?: PresentPaymentSheetOptions): Promise<PaymentSheetResult>;
  update(patch: Partial<IntentConfiguration>): Promise<UpdateResult>;
  destroy(): Promise<void>;
};

export type FlowController = PaymentSheetController & {
  readonly paymentOption?: PaymentOptionDisplayData;
  confirm(): Promise<PaymentSheetResult>;
};

export type UsePaymentSheetOptions = {
  client?: StripeClient;
  enabled?: boolean;
  getConfiguration: () => Promise<CreatePaymentSheetOptions>;
};

export type PaymentSheetHookStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'presenting'
  | 'error';

export type FlowControllerHookStatus =
  | PaymentSheetHookStatus
  | 'selected'
  | 'confirming';
