import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import {
  useStripe,
  Address,
  BillingDetails,
  PaymentMethod,
  PaymentSheet,
  CaptureMethod,
} from '@stripe/stripe-react-native';
import { colors } from '../colors';
import Button from '../components/Button';
import PaymentScreen from '../components/PaymentScreen';
import * as backend from '../api/backend';
import CustomerSessionSwitch from '../components/CustomerSessionSwitch';
import { getClientSecretParams } from '../helpers';
import SelectedPaymentOption from '../components/SelectedPaymentOption';

const PAYMENT_SHEET_SUPERSEDED = 'This Payment Sheet is no longer active.';

// PaymentScreen renders this under StripeClientProvider, and that provider
// renders children only after it has installed this screen's client.
// initPaymentSheet passes a null client, which is that process client.
function InitialisePaymentSheetAfterClient({
  customerKeyType,
  initialise,
  setEnabled,
}: {
  customerKeyType: string;
  initialise: () => Promise<void>;
  setEnabled: (enabled: boolean) => void;
}) {
  useEffect(() => {
    setEnabled(false);
    initialise().catch((err) => console.log(err));
  }, [customerKeyType, initialise, setEnabled]);

  return null;
}

export default function PaymentSheetDeferredIntentMultiStepScreen() {
  const { initPaymentSheet, presentPaymentSheet, confirmPaymentSheetPayment } =
    useStripe();
  const [paymentSheetEnabled, setPaymentSheetEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const configureRequest = useRef(0);
  const [paymentMethodOption, setPaymentMethodOption] = useState<{
    image: string;
    label: string;
  } | null>(null);

  const [customerKeyType, setCustomerKeyType] = useState<string>(
    'legacy_ephemeral_key'
  );

  const fetchPaymentSheetParams = async (customer_key_type: string) => {
    const params = await backend.fetchPaymentSheetParams(customer_key_type);

    if (customer_key_type === 'customer_session') {
      const { customerSessionClientSecret, customer } = params;
      return {
        customerSessionClientSecret,
        customer,
      };
    } else {
      const { ephemeralKey, customer } = params;
      return {
        ephemeralKey,
        customer,
      };
    }
  };

  const initialisePaymentSheet = useCallback(async () => {
    const request = ++configureRequest.current;
    setLoading(true);

    try {
      const { customer, ...remainingParams } =
        await fetchPaymentSheetParams(customerKeyType);

      const clientSecretParams = getClientSecretParams(
        customerKeyType,
        remainingParams
      );

      const address: Address = {
        city: 'San Francisco',
        country: 'US',
        line1: '510 Townsend St.',
        line2: '123 Street',
        postalCode: '94102',
        state: 'California',
      };
      const billingDetails: BillingDetails = {
        name: 'Jane Doe',
        email: 'foo@bar.com',
        phone: '555-555-555',
        address: address,
      };

      const { error, paymentOption } = await initPaymentSheet({
        customFlow: true,
        merchantDisplayName: 'Example Inc.',
        style: 'automatic',
        returnURL: 'com.stripe.react.native://stripe-redirect',
        defaultBillingDetails: billingDetails,
        ...clientSecretParams,
        intentConfiguration: {
          confirmHandler: async (
            paymentMethod: PaymentMethod.Result,
            _shouldSavePaymentMethod: boolean,
            intentCreationCallback: (
              result: PaymentSheet.IntentCreationCallbackParams
            ) => void
          ) => {
            const { clientSecret, error: responseError } =
              await backend.createPaymentIntentForPaymentSheet({
                customerId: customer,
              });

            if (responseError) {
              intentCreationCallback({
                error: {
                  code: 'Failed',
                  message: responseError,
                  localizedMessage: responseError,
                },
              });
            } else {
              intentCreationCallback({ clientSecret });
            }
          },
          mode: {
            type: 'payment',
            captureMethod: CaptureMethod.Automatic,
            amount: 6099,
            currencyCode: 'USD',
          },
          paymentMethodTypes: ['card'],
        },
      });

      if (request !== configureRequest.current) {
        return;
      }
      if (!error) {
        setPaymentSheetEnabled(true);
      } else if (error.message !== PAYMENT_SHEET_SUPERSEDED) {
        Alert.alert(`Error code: ${error.code}`, error.message);
      }
      if (paymentOption) {
        setPaymentMethodOption(paymentOption);
      }
    } catch (error) {
      if (request === configureRequest.current) {
        console.log('error', error);
      }
    } finally {
      if (request === configureRequest.current) {
        setLoading(false);
      }
    }
  }, [customerKeyType, initPaymentSheet]);

  const toggleCustomerKeyType = (value: boolean) => {
    if (value) {
      setCustomerKeyType('customer_session');
    } else {
      setCustomerKeyType('legacy_ephemeral_key');
    }
  };

  const choosePaymentOption = async () => {
    const { error, paymentOption } = await presentPaymentSheet();

    if (error) {
      Alert.alert(`Error code: ${error.code}`, error.message);
    } else if (paymentOption) {
      setPaymentMethodOption({
        label: paymentOption.label,
        image: paymentOption.image,
      });
    } else {
      setPaymentMethodOption(null);
    }
  };

  const onPressBuy = async () => {
    setLoading(true);
    const { error } = await confirmPaymentSheetPayment();

    if (error) {
      Alert.alert(`Error code: ${error.code}`, error.message);
    } else {
      Alert.alert('Success', 'The payment was confirmed successfully!');
      setPaymentSheetEnabled(false);
    }
    setPaymentMethodOption(null);
    setLoading(false);
    await initialisePaymentSheet();
  };

  return (
    // In your app’s checkout, make a network request to the backend and initialize PaymentSheet.
    // To reduce loading time, make this request before the Checkout button is tapped, e.g. when the screen is loaded.
    <PaymentScreen>
      <InitialisePaymentSheetAfterClient
        customerKeyType={customerKeyType}
        initialise={initialisePaymentSheet}
        setEnabled={setPaymentSheetEnabled}
      />
      <CustomerSessionSwitch
        value={customerKeyType === 'customer_session'}
        onValueChange={toggleCustomerKeyType}
      />
      <SelectedPaymentOption paymentOption={paymentMethodOption} />
      <Button
        variant="primary"
        loading={loading}
        title={'Choose payment method'}
        disabled={!paymentSheetEnabled}
        onPress={choosePaymentOption}
      />

      <View style={styles.section}>
        <Button
          variant="primary"
          loading={loading}
          disabled={!paymentMethodOption || !paymentSheetEnabled}
          title={`Buy${
            paymentMethodOption ? ` with ${paymentMethodOption.label}` : ''
          }`}
          onPress={onPressBuy}
        />
      </View>
    </PaymentScreen>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  section: {
    marginTop: 40,
  },
  title: {
    fontSize: 18,
    marginBottom: 20,
    fontWeight: 'bold',
  },
  paymentMethodTitle: {
    color: colors.slate,
    fontWeight: 'bold',
  },
  image: {
    width: 26,
    height: 20,
  },
  text: {
    color: colors.white,
    fontSize: 16,
    fontWeight: '600',
    marginLeft: 12,
  },
});
