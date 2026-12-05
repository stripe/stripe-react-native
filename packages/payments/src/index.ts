import * as PaymentIntent from './types/paymentIntent';
import * as PaymentMethod from './types/paymentMethod';
import * as PlatformPay from './types/platformPay';
import * as SetupIntent from './types/setupIntent';

export {
  ANDROID_MIN_SDK,
  IOS_DEPLOYMENT_TARGET,
  rejectDisabledNewArchitecture,
} from '@stripe/react-native-core';

export {
  confirmPayment,
  confirmSetupIntent,
  createPaymentMethod,
  createTokenForCVCUpdate,
  handleNextAction,
  handleNextActionForSetup,
  retrievePaymentIntent,
  retrieveSetupIntent,
} from './headless';

export {
  createFlowController,
  createPaymentSheet,
  resetPaymentSheetCustomer,
} from './paymentSheet';

export { createEmbeddedPaymentElement } from './embeddedPaymentElement';
export { EmbeddedPaymentElementView } from './EmbeddedPaymentElementView';
export { useEmbeddedPaymentElement } from './useEmbeddedPaymentElement';

export {
  createPlatformPay,
  createPlatformPayPaymentMethod,
} from './platformPay';
export { PlatformPayButton } from './PlatformPayButton';
export { usePlatformPay } from './usePlatformPay';

export { AuBECSDebitForm } from './AuBECSDebitForm';
export { CardField } from './CardField';
export { CardForm } from './CardForm';

export { PaymentMethodMessagingElement } from './PaymentMethodMessagingElement';
export { createPaymentMethodMessaging } from './paymentMethodMessaging';
export { usePaymentMethodMessaging } from './usePaymentMethodMessaging';

export {
  useConfirmPayment,
  useConfirmSetupIntent,
  useCreatePaymentMethod,
  useCreateTokenForCVCUpdate,
  useHandleNextAction,
  useHandleNextActionForSetup,
  useCreatePlatformPayPaymentMethod,
} from './hooks';
export type { HeadlessOptions, HeadlessStatus } from './hooks';

export { useFlowController, usePaymentSheet } from './usePaymentSheet';
export { createCustomerSheet } from './customerSheet';
export { useCustomerSheet } from './useCustomerSheet';
export { createAddressSheet } from './addressSheet';
export { useAddressSheet } from './useAddressSheet';
export type {
  ConfirmHandler,
  ConfirmationTokenConfirmHandler,
  CreatePaymentSheetOptions,
  FlowController,
  FlowControllerHookStatus,
  IntentConfiguration,
  OnConfirm,
  PaymentOptionDisplayData,
  PaymentSheetController,
  PaymentSheetHookStatus,
  PaymentSheetResult,
  PresentPaymentSheetOptions,
  UpdateResult,
  UsePaymentSheetOptions,
} from './types/paymentSheet';

export type {
  ClientSecretProvider,
  CreateCustomerSheetOptions,
  CustomerAdapter,
  CustomerSheetController,
  CustomerSheetHookStatus,
  CustomerSheetIntentConfiguration,
  CustomerSheetResult,
  PresentCustomerSheetOptions,
  UseCustomerSheetOptions,
} from './types/customerSheet';

export type {
  AddressSheetController,
  AddressSheetResult,
  CollectAddressResult,
  CreateAddressSheetOptions,
  PresentAddressSheetOptions,
  UseAddressSheetOptions,
} from './types/addressSheet';

export type {
  CreateEmbeddedPaymentElementOptions,
  EmbeddedFormSheetAction,
  EmbeddedPaymentElementController,
  EmbeddedPaymentElementHookStatus,
  EmbeddedPaymentElementResult,
  EmbeddedRowSelectionBehavior,
  UseEmbeddedPaymentElementOptions,
  UseEmbeddedPaymentElementResult,
} from './types/embeddedPaymentElement';

export type {
  CreatePlatformPayOptions,
  PlatformPayButtonAppearance,
  PlatformPayButtonType,
  PlatformPayController,
  PlatformPayHookStatus,
  PlatformPayPaymentMethod,
  PlatformPayResult,
  PlatformPayUpdateOptions,
  PresentPlatformPayOptions,
  UsePlatformPayOptions,
  UsePlatformPayResult,
} from './types/platformPayApi';
export type { PlatformPayButtonProps } from './PlatformPayButton';
export type {
  ApplePayBaseParams,
  ApplePayPaymentMethodParams,
} from './types/platformPay';
export type { LinkAppearance } from './types/linkAppearance';
export type { AuBECSDebitFormProps } from './AuBECSDebitForm';
export type { CardFieldProps } from './CardField';
export type { CardFormProps } from './CardForm';
export type { PaymentMethodMessagingElementProps } from './PaymentMethodMessagingElement';
export type {
  UsePaymentMethodMessagingOptions,
  UsePaymentMethodMessagingResult,
} from './usePaymentMethodMessaging';
export { PaymentMethodMessagingElementStyle } from './paymentMethodMessaging';
export type {
  CreatePaymentMethodMessagingOptions,
  PaymentMethodMessagingController,
  PaymentMethodMessagingControllerStatus,
  PaymentMethodMessagingElementAppearance,
  PaymentMethodMessagingElementFont,
  PaymentMethodMessagingHookStatus,
  PaymentMethodMessagingThemedColor,
} from './paymentMethodMessaging';
export { CardBrand, CardFieldInput } from './types/cardEntry';
export type { AuBECSDebitFormComponent, CardFormView } from './types/cardEntry';

export { PaymentIntent, PaymentMethod, PlatformPay, SetupIntent };
