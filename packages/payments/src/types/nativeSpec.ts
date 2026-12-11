import type { StripeErrorPayload } from '@stripe/react-native-core';
import type { AddressDetails, BillingDetails } from './common';
import type {
  EmbeddedFormSheetAction,
  EmbeddedRowSelectionBehavior,
} from './embeddedPaymentElement';
import type { Result as PaymentIntentResult } from './paymentIntent';
import type { FutureUsage } from './paymentIntent';
import type {
  Result as PaymentMethodResult,
  Type as PaymentMethodType,
} from './paymentMethod';
import type {
  CustomPaymentMethodResult,
  IntentCreationCallbackParams,
  PaymentOptionDisplayData,
} from './paymentSheet';
import type { Result as SetupIntentResult } from './setupIntent';
import type { TokenResult } from './token';

type OperationFailureCode = 'Canceled' | 'Failed' | 'Unknown';

type ThemedColor = string | { light?: string; dark?: string };

type EdgeInsets = {
  top?: number;
  left?: number;
  bottom?: number;
  right?: number;
};

type Shadow = {
  color?: string;
  opacity?: number;
  offset?: { x?: number; y?: number };
  blurRadius?: number;
};

type ColorPalette = {
  primary?: string;
  background?: string;
  componentBackground?: string;
  componentBorder?: string;
  componentDivider?: string;
  primaryText?: string;
  secondaryText?: string;
  componentText?: string;
  placeholderText?: string;
  icon?: string;
  error?: string;
};

type PrimaryButtonColors = {
  background?: string;
  text?: string;
  border?: string;
  successBackgroundColor?: ThemedColor;
  successTextColor?: ThemedColor;
};

export type AppearanceParams = {
  font?: { family?: string; scale?: number };
  colors?: ColorPalette | { light?: ColorPalette; dark?: ColorPalette };
  shapes?: {
    borderRadius?: number;
    borderWidth?: number;
    shadow?: Shadow;
  };
  primaryButton?: {
    font?: { family?: string };
    colors?:
      | PrimaryButtonColors
      | { light?: PrimaryButtonColors; dark?: PrimaryButtonColors };
    shapes?: {
      borderRadius?: number;
      borderWidth?: number;
      shadow?: Shadow;
      height?: number;
    };
  };
  embeddedPaymentElement?: {
    row?: {
      style?:
        | 'flatWithRadio'
        | 'floatingButton'
        | 'flatWithCheckmark'
        | 'flatWithDisclosure';
      additionalInsets?: number;
      flat?: {
        separatorThickness?: number;
        separatorColor?: ThemedColor;
        separatorInsets?: EdgeInsets;
        topSeparatorEnabled?: boolean;
        bottomSeparatorEnabled?: boolean;
        radio?: {
          selectedColor?: ThemedColor;
          unselectedColor?: ThemedColor;
        };
        checkmark?: { color?: ThemedColor };
        disclosure?: { color?: ThemedColor };
      };
      floating?: { spacing?: number };
    };
  };
  formInsetValues?: EdgeInsets;
  applyLiquidGlass?: boolean;
  navigationBarStyle?: 'plain' | 'glass';
};

export type BillingDetailsCollectionConfiguration = {
  name?: 'automatic' | 'never' | 'always';
  phone?: 'automatic' | 'never' | 'always';
  email?: 'automatic' | 'never' | 'always';
  address?: 'automatic' | 'never' | 'full';
  attachDefaultsToPaymentMethod?: boolean | Boolean;
};

export type CardBrandAcceptance =
  | { filter: 'all' }
  | {
      filter: 'allowed' | 'disallowed';
      brands: Array<'visa' | 'mastercard' | 'amex' | 'discover'>;
    };

type SheetCartItem =
  | {
      paymentType: 'Deferred';
      deferredDate: number;
      label: string;
      amount: string;
    }
  | {
      paymentType: 'Immediate';
      isPending?: boolean;
      label: string;
      amount: string;
    }
  | {
      paymentType: 'Recurring';
      intervalUnit: 'minute' | 'hour' | 'day' | 'month' | 'year';
      intervalCount: number;
      startDate?: number;
      endDate?: number;
      label: string;
      amount: string;
    };

type ApplePayParams = {
  merchantCountryCode: string;
  cartItems?: SheetCartItem[];
  buttonType?: number;
  request?: Record<string, unknown>;
  setOrderTracking?: (
    completion: (
      orderIdentifier: string,
      orderTypeIdentifier: string,
      authenticationToken: string,
      webServiceUrl: string
    ) => void
  ) => void;
};

type GooglePayParams = {
  merchantCountryCode: string;
  currencyCode?: string;
  testEnv?: boolean;
  label?: string;
  amount?: string;
  buttonType?: number;
};

type CustomPaymentMethod = {
  id: string;
  subtitle?: string;
  disableBillingDetailCollection?: boolean;
};

type CustomPaymentMethodConfiguration = {
  customPaymentMethods: CustomPaymentMethod[];
  confirmCustomPaymentMethodCallback: (
    customPaymentMethod: CustomPaymentMethod,
    billingDetails: BillingDetails | null,
    resultHandler: (result: CustomPaymentMethodResult) => void
  ) => void;
};

export type ConfirmationTokenShape = {
  id: string;
  created: number;
  expiresAt?: number;
  liveMode: boolean;
  paymentIntentId?: string;
  setupIntentId?: string;
  returnURL?: string;
  setupFutureUsage?: FutureUsage;
  paymentMethodPreview?: {
    type: PaymentMethodType;
    billingDetails?: BillingDetails;
    allowRedisplay?: 'always' | 'limited' | 'unspecified';
    customerId?: string;
    allResponseFields: Record<string, any>;
  };
  shipping?: {
    address: BillingDetails['address'];
    name?: string;
    phone?: string;
  };
  allResponseFields: Record<string, any>;
};

export type NativeIntentConfiguration = {
  confirmHandler?: (
    paymentMethod: PaymentMethodResult,
    shouldSavePaymentMethod: boolean,
    intentCreationCallback: (result: IntentCreationCallbackParams) => void
  ) => void;
  confirmationTokenConfirmHandler?: (
    confirmationToken: ConfirmationTokenShape,
    intentCreationCallback: (result: IntentCreationCallbackParams) => void
  ) => void;
  mode:
    | {
        type: 'payment';
        amount: number;
        currencyCode: string;
        setupFutureUsage?: FutureUsage;
        captureMethod: 'Automatic' | 'Manual' | 'AutomaticAsync';
        paymentMethodOptions?: {
          setupFutureUsageValues: { [key: string]: FutureUsage };
        };
      }
    | {
        type: 'setup';
        currencyCode?: string;
        setupFutureUsage: FutureUsage;
      };
  onBehalfOf?: string;
  paymentMethodTypes?: string[];
  allowedPaymentMethodTypes?: string[];
  excludedPaymentMethodTypes?: string[];
};

export type SetupParams = {
  merchantDisplayName: string;
  customerId?: string;
  customerEphemeralKeySecret?: string;
  customerSessionClientSecret?: string;
  customFlow?: boolean;
  applePay?: ApplePayParams;
  googlePay?: GooglePayParams;
  link?: { display?: 'automatic' | 'never' };
  style?: 'alwaysLight' | 'alwaysDark' | 'automatic';
  returnURL?: string;
  billingDetailsCollectionConfiguration?: BillingDetailsCollectionConfiguration;
  defaultBillingDetails?: BillingDetails;
  defaultShippingDetails?: AddressDetails;
  allowsDelayedPaymentMethods?: boolean;
  appearance?: AppearanceParams;
  primaryButtonLabel?: string;
  removeSavedPaymentMethodMessage?: string;
  preferredNetworks?: number[];
  paymentMethodOrder?: Array<string | String>;
  allowsRemovalOfLastSavedPaymentMethod?: boolean;
  paymentMethodLayout?: 'Horizontal' | 'Vertical' | 'Automatic';
  cardBrandAcceptance?: CardBrandAcceptance;
  cardFundingFiltering?: {
    allowedCardFundingTypes?: Array<'debit' | 'credit' | 'prepaid' | 'unknown'>;
  };
  customPaymentMethodConfiguration?: CustomPaymentMethodConfiguration;
  opensCardScannerAutomatically?: boolean;
  termsDisplay?: { [key: string]: 'automatic' | 'never' };
  paymentIntentClientSecret?: string;
  setupIntentClientSecret?: string;
  intentConfiguration?: NativeIntentConfiguration;
};

type OperationResult<T extends Record<string, unknown>> =
  | (T & { error?: undefined })
  | ({ [K in keyof T]?: undefined } & {
      error: StripeErrorPayload<OperationFailureCode>;
    });

export type ConfirmPaymentResult = OperationResult<{
  paymentIntent: PaymentIntentResult;
}>;

export type HandleNextActionResult = ConfirmPaymentResult;

export type RetrievePaymentIntentResult = OperationResult<{
  paymentIntent: PaymentIntentResult;
}>;

export type ConfirmSetupIntentResult = OperationResult<{
  setupIntent: SetupIntentResult;
}>;

export type HandleNextActionForSetupResult = ConfirmSetupIntentResult;

export type RetrieveSetupIntentResult = OperationResult<{
  setupIntent: SetupIntentResult;
}>;

export type CreatePaymentMethodResult = OperationResult<{
  paymentMethod: PaymentMethodResult;
}>;

export type CreateTokenForCVCUpdateResult = OperationResult<{
  tokenId: string;
}>;

export type CreateTokenResult = OperationResult<{
  token: TokenResult;
}>;

export type OpenApplePaySetupResult =
  | { error?: undefined }
  | { error: StripeErrorPayload<OperationFailureCode> };

export type CustomerSheetInitParams = {
  style?: 'alwaysLight' | 'alwaysDark' | 'automatic';
  appearance?: AppearanceParams;
  merchantDisplayName?: string;
  headerTextForSelectionScreen?: string;
  defaultBillingDetails?: BillingDetails;
  billingDetailsCollectionConfiguration?: BillingDetailsCollectionConfiguration;
  returnURL?: string;
  removeSavedPaymentMethodMessage?: string;
  applePayEnabled?: boolean;
  googlePayEnabled?: boolean;
  paymentMethodOrder?: Array<string | String>;
  preferredNetworks?: number[];
  allowsRemovalOfLastSavedPaymentMethod?: boolean;
  cardBrandAcceptance?: CardBrandAcceptance;
  opensCardScannerAutomatically?: boolean;
  customerId?: string;
  setupIntentClientSecret?: string;
  customerEphemeralKeySecret?: string;
  customerAdapter?: {
    fetchPaymentMethods?(): Promise<ReadonlyArray<object>>;
    attachPaymentMethod?(paymentMethodId: string): Promise<object>;
    detachPaymentMethod?(paymentMethodId: string): Promise<object>;
    setSelectedPaymentOption?(paymentOption: string | null): Promise<void>;
    fetchSelectedPaymentOption?(): Promise<string | null>;
    setupIntentClientSecretForCustomerAttach?(): Promise<string>;
  };
  intentConfiguration?: {
    paymentMethodTypes?: string[];
    onBehalfOf?: string;
  };
  clientSecretProvider?: {
    provideSetupIntentClientSecret(): Promise<string>;
    provideCustomerSessionClientSecret(): Promise<{
      customerId: string;
      clientSecret: string;
    }>;
  };
};

export type CustomerSheetPresentParams = {
  presentationStyle?:
    | 'fullscreen'
    | 'popover'
    | 'pageSheet'
    | 'formSheet'
    | 'automatic'
    | 'overFullScreen';
  animationStyle?: 'flip' | 'curl' | 'slide' | 'dissolve';
  timeout?: number;
};

export type CustomerSheetNativeResult = {
  paymentOption?: PaymentOptionDisplayData;
  paymentMethod?: PaymentMethodResult;
  error?: StripeErrorPayload<'Failed' | 'Canceled'>;
};

export type EmbeddedPaymentElementConfiguration = {
  merchantDisplayName: string;
  customerId?: string;
  customerEphemeralKeySecret?: string;
  customerSessionClientSecret?: string;
  applePay?: ApplePayParams;
  googlePay?: GooglePayParams;
  link?: { display?: 'automatic' | 'never' };
  style?: 'alwaysLight' | 'alwaysDark' | 'automatic';
  returnURL?: string;
  billingDetailsCollectionConfiguration?: BillingDetailsCollectionConfiguration;
  defaultBillingDetails?: BillingDetails;
  defaultShippingDetails?: AddressDetails;
  allowsDelayedPaymentMethods?: boolean;
  appearance?: AppearanceParams;
  primaryButtonLabel?: string;
  removeSavedPaymentMethodMessage?: string;
  preferredNetworks?: number[];
  paymentMethodOrder?: Array<string | String>;
  allowsRemovalOfLastSavedPaymentMethod?: boolean;
  cardBrandAcceptance?: CardBrandAcceptance;
  cardFundingFiltering?: {
    allowedCardFundingTypes?: Array<'debit' | 'credit' | 'prepaid' | 'unknown'>;
  };
  formSheetAction?: EmbeddedFormSheetAction;
  customPaymentMethodConfiguration?: CustomPaymentMethodConfiguration;
  rowSelectionBehavior?: EmbeddedRowSelectionBehavior;
  embeddedViewDisplaysMandateText?: boolean;
  opensCardScannerAutomatically?: boolean;
};
