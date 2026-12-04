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
  useConfirmPayment,
  useConfirmSetupIntent,
  useCreatePaymentMethod,
  useCreateTokenForCVCUpdate,
  useHandleNextAction,
  useHandleNextActionForSetup,
} from './hooks';
export type { HeadlessOptions, HeadlessStatus } from './hooks';

export { PaymentIntent, PaymentMethod, SetupIntent };
