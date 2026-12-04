import * as PaymentIntent from './types/paymentIntent';
import * as PaymentMethod from './types/paymentMethod';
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
  useConfirmPayment,
  useConfirmSetupIntent,
  useCreatePaymentMethod,
  useCreateTokenForCVCUpdate,
  useHandleNextAction,
  useHandleNextActionForSetup,
} from './hooks';
export type { HeadlessOptions, HeadlessStatus } from './hooks';

export { useFlowController, usePaymentSheet } from './usePaymentSheet';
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
  CreateEmbeddedPaymentElementOptions,
  EmbeddedFormSheetAction,
  EmbeddedPaymentElementController,
  EmbeddedPaymentElementHookStatus,
  EmbeddedPaymentElementResult,
  EmbeddedRowSelectionBehavior,
  UseEmbeddedPaymentElementOptions,
  UseEmbeddedPaymentElementResult,
} from './types/embeddedPaymentElement';

export { PaymentIntent, PaymentMethod, SetupIntent };
