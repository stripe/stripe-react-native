import React from 'react';
import { EventSubscription } from 'react-native';
import NativeStripePayments from '../nativeStripePayments';
import type {
  CustomerSheetInitParams,
  CustomerSheetPresentParams,
  CustomerSheetResult,
  CustomerAdapter,
  StripeError,
  CustomerSheetError,
  ClientSecretProvider,
} from '../types';
import { addListener } from '../events';

let fetchPaymentMethodsCallback: EventSubscription | null = null;
let attachPaymentMethodCallback: EventSubscription | null = null;
let detachPaymentMethodCallback: EventSubscription | null = null;
let setSelectedPaymentOptionCallback: EventSubscription | null = null;
let fetchSelectedPaymentOptionCallback: EventSubscription | null = null;
let setupIntentClientSecretForCustomerAttachCallback: EventSubscription | null =
  null;

let setupIntentClientSecretProviderCallback: EventSubscription | null = null;
let customerSessionClientSecretProviderCallback: EventSubscription | null =
  null;

function customerSheetRequestError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

type CustomerSheetRequestResponse = {
  requestId: string;
  error?: string;
  paymentMethods?: readonly object[];
  paymentMethod?: object;
  paymentOption?: string | null;
  clientSecret?: string;
};

async function answerCustomerSheetRequest(
  requestId: string,
  run: () => Promise<Omit<CustomerSheetRequestResponse, 'requestId'>>
): Promise<void> {
  let response: CustomerSheetRequestResponse;
  try {
    response = { requestId, ...(await run()) };
  } catch (error) {
    response = { requestId, error: customerSheetRequestError(error) };
  }
  await NativeStripePayments.customerSheetRequestCallback(response);
}

/** Initialize an instance of Customer Sheet with your desired configuration. */
const initialize = async (
  params: CustomerSheetInitParams
): Promise<{
  error?: StripeError<CustomerSheetError>;
}> => {
  const customerAdapterOverrides = params.customerAdapter
    ? {
        fetchPaymentMethods: !!params.customerAdapter.fetchPaymentMethods,
        attachPaymentMethod: !!params.customerAdapter.attachPaymentMethod,
        detachPaymentMethod: !!params.customerAdapter.detachPaymentMethod,
        setSelectedPaymentOption:
          !!params.customerAdapter.setSelectedPaymentOption,
        fetchSelectedPaymentOption:
          !!params.customerAdapter.fetchSelectedPaymentOption,
        setupIntentClientSecretForCustomerAttach:
          !!params.customerAdapter.setupIntentClientSecretForCustomerAttach,
      }
    : {};

  try {
    const { error } = await NativeStripePayments.initCustomerSheet(
      params,
      customerAdapterOverrides,
      null,
      false
    );
    if (error) {
      return { error };
    }
    if (params.customerAdapter) {
      configureCustomerAdapterEventListeners(params.customerAdapter);
    }
    if (params.clientSecretProvider) {
      configureClientSecretProviderEventListeners(params.clientSecretProvider);
    }
    return {};
  } catch (error: any) {
    return {
      error,
    };
  }
};

const configureCustomerAdapterEventListeners = (
  customerAdapter: CustomerAdapter
): void => {
  if (customerAdapter.fetchPaymentMethods) {
    fetchPaymentMethodsCallback?.remove();
    fetchPaymentMethodsCallback = addListener(
      'onCustomerAdapterFetchPaymentMethodsCallback',
      async ({ requestId }) => {
        await answerCustomerSheetRequest(requestId, async () => {
          if (customerAdapter.fetchPaymentMethods) {
            return {
              paymentMethods: await customerAdapter.fetchPaymentMethods(),
            };
          }
          throw new Error(
            '[@stripe/stripe-react-native] Tried to call `fetchPaymentMethods` on your CustomerAdapter, but no matching method was found.'
          );
        });
      }
    );
  }

  if (customerAdapter.attachPaymentMethod) {
    attachPaymentMethodCallback?.remove();
    attachPaymentMethodCallback = addListener(
      'onCustomerAdapterAttachPaymentMethodCallback',
      async ({ requestId, paymentMethodId }) => {
        await answerCustomerSheetRequest(requestId, async () => {
          if (customerAdapter.attachPaymentMethod) {
            return {
              paymentMethod:
                await customerAdapter.attachPaymentMethod(paymentMethodId),
            };
          }
          throw new Error(
            '[@stripe/stripe-react-native] Tried to call `attachPaymentMethod` on your CustomerAdapter, but no matching method was found.'
          );
        });
      }
    );
  }

  if (customerAdapter.detachPaymentMethod) {
    detachPaymentMethodCallback?.remove();
    detachPaymentMethodCallback = addListener(
      'onCustomerAdapterDetachPaymentMethodCallback',
      async ({ requestId, paymentMethodId }) => {
        await answerCustomerSheetRequest(requestId, async () => {
          if (customerAdapter.detachPaymentMethod) {
            return {
              paymentMethod:
                await customerAdapter.detachPaymentMethod(paymentMethodId),
            };
          }
          throw new Error(
            '[@stripe/stripe-react-native] Tried to call `detachPaymentMethod` on your CustomerAdapter, but no matching method was found.'
          );
        });
      }
    );
  }

  if (customerAdapter.setSelectedPaymentOption) {
    setSelectedPaymentOptionCallback?.remove();
    setSelectedPaymentOptionCallback = addListener(
      'onCustomerAdapterSetSelectedPaymentOptionCallback',
      async ({ requestId, paymentOption }) => {
        await answerCustomerSheetRequest(requestId, async () => {
          if (customerAdapter.setSelectedPaymentOption) {
            await customerAdapter.setSelectedPaymentOption(paymentOption);
            return {};
          }
          throw new Error(
            '[@stripe/stripe-react-native] Tried to call `setSelectedPaymentOption` on your CustomerAdapter, but no matching method was found.'
          );
        });
      }
    );
  }

  if (customerAdapter.fetchSelectedPaymentOption) {
    fetchSelectedPaymentOptionCallback?.remove();
    fetchSelectedPaymentOptionCallback = addListener(
      'onCustomerAdapterFetchSelectedPaymentOptionCallback',
      async ({ requestId }) => {
        await answerCustomerSheetRequest(requestId, async () => {
          if (customerAdapter.fetchSelectedPaymentOption) {
            return {
              paymentOption: await customerAdapter.fetchSelectedPaymentOption(),
            };
          }
          throw new Error(
            '[@stripe/stripe-react-native] Tried to call `fetchSelectedPaymentOption` on your CustomerAdapter, but no matching method was found.'
          );
        });
      }
    );
  }

  if (customerAdapter.setupIntentClientSecretForCustomerAttach) {
    setupIntentClientSecretForCustomerAttachCallback?.remove();
    setupIntentClientSecretForCustomerAttachCallback = addListener(
      'onCustomerAdapterSetupIntentClientSecretForCustomerAttachCallback',
      async ({ requestId }) => {
        await answerCustomerSheetRequest(requestId, async () => {
          if (customerAdapter.setupIntentClientSecretForCustomerAttach) {
            return {
              clientSecret:
                await customerAdapter.setupIntentClientSecretForCustomerAttach(),
            };
          }
          throw new Error(
            '[@stripe/stripe-react-native] Tried to call `setupIntentClientSecretForCustomerAttach` on your CustomerAdapter, but no matching method was found.'
          );
        });
      }
    );
  }
};

function configureClientSecretProviderEventListeners(
  clientSecretProvider: ClientSecretProvider
): void {
  setupIntentClientSecretProviderCallback?.remove();
  setupIntentClientSecretProviderCallback = addListener(
    'onCustomerSessionProviderSetupIntentClientSecret',
    async ({ requestId }) => {
      await answerCustomerSheetRequest(requestId, async () => ({
        clientSecret:
          await clientSecretProvider.provideSetupIntentClientSecret(),
      }));
    }
  );
  customerSessionClientSecretProviderCallback?.remove();
  customerSessionClientSecretProviderCallback = addListener(
    'onCustomerSessionProviderCustomerSessionClientSecret',
    async ({ requestId }) => {
      let response;
      try {
        const { customerId, clientSecret } =
          await clientSecretProvider.provideCustomerSessionClientSecret();
        response = { requestId, customerId, clientSecret };
      } catch (error) {
        response = {
          requestId,
          error: error instanceof Error ? error.message : String(error),
        };
      }
      await NativeStripePayments.clientSecretProviderCustomerSessionClientSecretCallback(
        response
      );
    }
  );
}

/** Launches the Customer Sheet UI. */
const present = async (
  params: CustomerSheetPresentParams = {}
): Promise<CustomerSheetResult> => {
  try {
    return await NativeStripePayments.presentCustomerSheet(params);
  } catch (error: any) {
    return {
      error,
    };
  }
};

/**
 * You can use this to obtain the selected payment method without presenting the CustomerSheet.
 * This will return an error if you have not called `.initialize`
 */
const retrievePaymentOptionSelection =
  async (): Promise<CustomerSheetResult> => {
    try {
      return await NativeStripePayments.retrieveCustomerSheetPaymentOptionSelection();
    } catch (error: any) {
      return {
        error,
      };
    }
  };

/**
 *  Props
 */
export type Props = {
  /** Whether the sheet is visible. Defaults to false. */
  visible: boolean;
  /** Called when the user submits, dismisses, or cancels the sheet, or when an error occurs. */
  onResult: (result: CustomerSheetResult) => void;
} & CustomerSheetInitParams &
  CustomerSheetPresentParams;

/**
 * A component wrapper around the Customer Sheet functions. Upon passing `true` to the `visible` prop,
 * Customer Sheet will call `initialize` and `present`, and the result(s) will be passed through to the
 * onResult callback.
 *
 * @example
 * ```ts
 *  const [selectedPaymentOption, setSelectedPaymentOption] = React.useState(null);
 *  const [customerSheetVisible, setCustomerSheetVisible] = React.useState(false);
 *
 *  return (
 *    <CustomerSheet
 *      visible={customerSheetVisible}
 *      customerEphemeralKeySecret={ephemeralKeySecret}
 *      customerId={customer}
 *      returnURL={'stripe-example://stripe-redirect'}
 *      onResult={({ error, paymentOption, paymentMethod }) => {
 *        setCustomerSheetVisible(false);
 *        if (error) {
 *          Alert.alert(error.code, error.localizedMessage);
 *        }
 *        if (paymentOption) {
 *          setSelectedPaymentOption(paymentOption);
 *          console.log(JSON.stringify(paymentOption, null, 2));
 *        }
 *        if (paymentMethod) {
 *          console.log(JSON.stringify(paymentMethod, null, 2));
 *        }
 *      }}
 *    />
 *  );
 * ```
 * @param __namedParameters Props
 * @returns JSX.Element
 * @category ReactComponents
 */
function Component({
  visible,
  presentationStyle,
  animationStyle,
  style,
  appearance,
  merchantDisplayName,
  headerTextForSelectionScreen,
  defaultBillingDetails,
  billingDetailsCollectionConfiguration,
  returnURL,
  removeSavedPaymentMethodMessage,
  applePayEnabled,
  googlePayEnabled,
  timeout,
  onResult,
  // CustomerAdapter Init Params
  setupIntentClientSecret,
  customerId,
  customerEphemeralKeySecret,
  customerAdapter,
  // CustomerSession Init Params
  intentConfiguration,
  clientSecretProvider,
}: Props) {
  React.useEffect(() => {
    if (visible) {
      const optionalParams = {
        style,
        appearance,
        merchantDisplayName,
        headerTextForSelectionScreen,
        defaultBillingDetails,
        billingDetailsCollectionConfiguration,
        returnURL,
        removeSavedPaymentMethodMessage,
        applePayEnabled,
        googlePayEnabled,
      };

      const requiredParams =
        intentConfiguration != null && clientSecretProvider != null
          ? {
              intentConfiguration: intentConfiguration,
              clientSecretProvider: clientSecretProvider,
            }
          : {
              customerId: customerId,
              setupIntentClientSecret,
              customerEphemeralKeySecret,
              customerAdapter,
            };

      const params: CustomerSheetInitParams = {
        ...optionalParams,
        ...requiredParams,
      };

      initialize(params).then((initResult) => {
        if (initResult.error) {
          onResult(initResult);
        } else {
          present({
            timeout,
            presentationStyle,
            animationStyle,
          }).then((presentResult) => {
            onResult(presentResult);
          });
        }
      });
    }
    // Only run this hook when visible prop changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  return null;
}

/**
 * The Customer Sheet is a prebuilt UI component that lets your customers manage their saved payment methods.
 */
export const CustomerSheet = {
  Component,
  initialize,
  present,
  retrievePaymentOptionSelection,
};
