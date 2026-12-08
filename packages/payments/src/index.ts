import * as PaymentIntent from './types/paymentIntent';
import * as PaymentMethod from './types/paymentMethod';
import * as PlatformPay from './types/platformPay';
import * as SetupIntent from './types/setupIntent';
import {
  default as NativeCardField,
  Commands as NativeCardFieldCommands,
  type FocusChangeEvent as NativeCardFieldFocusChangeEvent,
} from './specs/NativeCardField';
import {
  default as NativeCardForm,
  Commands as NativeCardFormCommands,
  type FocusChangeEvent as NativeCardFormFocusChangeEvent,
} from './specs/NativeCardForm';
import {
  default as NativeEmbeddedPaymentElement,
  Commands as NativeEmbeddedPaymentElementCommands,
  type NativeProps as NativeEmbeddedPaymentElementProps,
} from './specs/NativeEmbeddedPaymentElement';
import type NativeStripePaymentsModuleType from './specs/NativeStripePaymentsModule';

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
export { AddressSheet } from './AddressSheet';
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

export type { AddressSheetProps } from './AddressSheet';
export type { CollectAddressResult } from './types/addressSheet';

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

export type { CheckoutCreateOptions } from './specs/NativeStripePaymentsModule';

// The spec calls TurboModuleRegistry.getEnforcing at module scope. A direct
// re-export would run that for every import of this entry, before tests can
// install their registry spy. Resolve the module on first property access.
function loadNativeStripePaymentsModule(): typeof NativeStripePaymentsModuleType {
  const loaded = require('./specs/NativeStripePaymentsModule') as {
    default: typeof NativeStripePaymentsModuleType;
  };
  return loaded.default;
}

export const NativeStripePaymentsModule: typeof NativeStripePaymentsModuleType =
  new Proxy({} as typeof NativeStripePaymentsModuleType, {
    get(_target, property, _receiver) {
      const actual = loadNativeStripePaymentsModule();
      return Reflect.get(actual, property, actual);
    },
    set(_target, property, value, _receiver) {
      const actual = loadNativeStripePaymentsModule();
      return Reflect.set(actual, property, value, actual);
    },
    has(_target, property) {
      return Reflect.has(loadNativeStripePaymentsModule(), property);
    },
    ownKeys() {
      return Reflect.ownKeys(loadNativeStripePaymentsModule());
    },
    getOwnPropertyDescriptor(_target, property) {
      const descriptor = Reflect.getOwnPropertyDescriptor(
        loadNativeStripePaymentsModule(),
        property
      );
      if (descriptor && !descriptor.configurable) {
        return { ...descriptor, configurable: true };
      }
      return descriptor;
    },
  });
export {
  NativeCardField,
  NativeCardFieldCommands,
  type NativeCardFieldFocusChangeEvent,
};
export {
  NativeCardForm,
  NativeCardFormCommands,
  type NativeCardFormFocusChangeEvent,
};
export { default as NativeAuBECSDebitForm } from './specs/NativeAuBECSDebitForm';
export { default as NativeAddressSheet } from './specs/NativeAddressSheet';
export { default as NativeApplePayButton } from './specs/NativeApplePayButton';
export { default as NativeGooglePayButton } from './specs/NativeGooglePayButton';
export { default as NativeStripeContainer } from './specs/NativeStripeContainer';
export { default as NativePaymentMethodMessagingElement } from './specs/NativePaymentMethodMessagingElement';
export { default as NativeCheckoutPaymentElement } from './specs/NativeCheckoutPaymentElement';
export { default as NativeCheckoutCurrencySelectorElement } from './specs/NativeCheckoutCurrencySelectorElement';
export { default as NativeCheckoutExpressCheckoutElement } from './specs/NativeCheckoutExpressCheckoutElement';
export {
  NativeEmbeddedPaymentElement,
  NativeEmbeddedPaymentElementCommands,
  type NativeEmbeddedPaymentElementProps,
};
