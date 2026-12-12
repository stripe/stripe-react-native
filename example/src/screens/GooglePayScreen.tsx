import React, { useCallback, useState } from 'react';
import {
  createPlatformPayPaymentMethod,
  createPlatformPayToken,
  confirmPlatformPayPayment,
  isPlatformPaySupported,
  PlatformPay,
  PlatformPayButton,
} from '@stripe/stripe-react-native';
import PaymentScreen from '../components/PaymentScreen';
import { createPaymentIntent } from '../api/backend';
import { Alert, StyleSheet, View } from 'react-native';

export default function GooglePayScreen() {
  const [isGooglePaySupported, setIsGooglePaySupported] = useState(false);
  const [clientSecret, setClientSecret] = useState<String | null>(null);

  const onInit = useCallback(() => {
    checkIfGooglePayIsSupported();
    fetchPaymentIntentClientSecret();
  }, []);

  const checkIfGooglePayIsSupported = async () => {
    setIsGooglePaySupported(await isPlatformPaySupported());
  };

  const fetchPaymentIntentClientSecret = async () => {
    const result = await createPaymentIntent({
      currency: 'usd',
      items: ['id-1'],
    });
    if (!result.clientSecret) {
      Alert.alert('Error fetching client secret.', result.error);
    }
    setClientSecret(result.clientSecret);
  };

  const pay = async () => {
    const { error, paymentIntent } = await confirmPlatformPayPayment(
      clientSecret as string,
      {
        googlePay: {
          testEnv: true,
          merchantName: 'Test',
          merchantCountryCode: 'US',
          currencyCode: 'usd',
          billingAddressConfig: {
            format: PlatformPay.BillingAddressFormat.Full,
            isPhoneNumberRequired: true,
            isRequired: true,
          },
        },
      }
    );

    if (error) {
      Alert.alert('Failure', error.localizedMessage);
    } else {
      Alert.alert('Success', 'Check the logs for payment intent details.');
      console.log(JSON.stringify(paymentIntent, null, 2));
      setClientSecret(null);
    }
  };

  /*
    As an alternative you can only create a paymentMethod instead of confirming the payment.
  */
  const createPaymentMethod = async () => {
    const { error, paymentMethod, shippingContact } =
      await createPlatformPayPaymentMethod({
        googlePay: {
          amount: 12,
          currencyCode: 'USD',
          testEnv: true,
          merchantName: 'Test',
          merchantCountryCode: 'US',
          billingAddressConfig: {
            format: PlatformPay.BillingAddressFormat.Full,
            isPhoneNumberRequired: true,
            isRequired: true,
          },
          shippingAddressConfig: {
            isRequired: true,
          },
          isEmailRequired: true,
        },
      });

    if (error) {
      Alert.alert('Failure', error.localizedMessage);
    } else {
      Alert.alert('Success', 'Check the logs for payment method details.');
      console.log(JSON.stringify(paymentMethod, null, 2));
      console.log(JSON.stringify(shippingContact, null, 2));
    }
  };

  const createToken = async () => {
    const { error, token, shippingContact } = await createPlatformPayToken({
      googlePay: {
        amount: 12,
        currencyCode: 'USD',
        testEnv: true,
        merchantName: 'Test',
        merchantCountryCode: 'US',
        billingAddressConfig: {
          format: PlatformPay.BillingAddressFormat.Full,
          isPhoneNumberRequired: true,
          isRequired: true,
        },
        shippingAddressConfig: {
          isRequired: true,
        },
        isEmailRequired: true,
      },
    });

    if (error) {
      Alert.alert('Failure', error.localizedMessage);
    } else {
      Alert.alert('Success', 'Check the logs for token details.');
      console.log(JSON.stringify(token, null, 2));
      console.log(JSON.stringify(shippingContact, null, 2));
    }
  };

  return (
    <PaymentScreen onInit={onInit}>
      <View style={styles.row}>
        <PlatformPayButton
          disabled={!isGooglePaySupported || !clientSecret}
          style={styles.donateButton}
          type={PlatformPay.ButtonType.Donate}
          borderRadius={0}
          onPress={pay}
          testID="donate-with-g-pay"
        />
      </View>

      <View style={styles.row}>
        <PlatformPayButton
          disabled={!isGooglePaySupported}
          style={styles.standardButton}
          type={PlatformPay.ButtonType.GooglePayMark}
          appearance={PlatformPay.ButtonStyle.White}
          borderRadius={25}
          onPress={createPaymentMethod}
          testID="pay-with-g-pay"
        />

        <PlatformPayButton
          disabled={!isGooglePaySupported}
          style={styles.buyButton}
          onPress={createToken}
          testID="buy-with-g-pay"
        />
      </View>
    </PaymentScreen>
  );
}

const styles = StyleSheet.create({
  row: {
    marginTop: 30,
    flexDirection: 'row',
    width: '100%',
    justifyContent: 'space-around',
  },
  donateButton: {
    width: 222,
    height: 48,
  },
  standardButton: {
    width: 112,
    height: 48,
  },
  buyButton: {
    width: 202,
    height: 48,
  },
});
