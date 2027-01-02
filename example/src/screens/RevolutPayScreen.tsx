import { PaymentMethod } from '@stripe/react-native-payments';
import React, { useState } from 'react';
import { Alert, StyleSheet, TextInput } from 'react-native';
import {
  useConfirmPayment,
  useConfirmSetupIntent,
} from '@stripe/react-native-payments';
import Button from '../components/Button';
import PaymentScreen from '../components/PaymentScreen';
import { createPaymentIntent, createSetupIntent } from '../api/backend';
import { colors } from '../colors';
import { CONFIRM_RETURN_URL } from '../confirmReturnUrl';
import { showError } from '../showError';

type BillingDetails = PaymentMethod.BillingDetails;

function RevolutPayScreenForm() {
  const [email, setEmail] = useState('');
  const { confirmPayment, status: paymentStatus } = useConfirmPayment();
  const loadingPayment = paymentStatus === 'loading';
  const { confirmSetupIntent, status: setupStatus } = useConfirmSetupIntent();
  const loadingSetup = setupStatus === 'loading';

  const fetchClientSecret = async (intentType: 'setup' | 'payment') => {
    const { clientSecret, error } = await (
      intentType === 'setup' ? createSetupIntent : createPaymentIntent
    )({
      email,
      currency: 'gbp',
      payment_method_types: ['revolut_pay'],
    });

    return { clientSecret, error };
  };

  const handlePayPress = async () => {
    const { clientSecret, error: clientSecretError } =
      await fetchClientSecret('payment');

    if (clientSecretError) {
      Alert.alert(`Error`, clientSecretError);
      return;
    }

    const billingDetails: BillingDetails = {
      name: 'John Doe',
      email,
    };

    try {
      const paymentIntent = await confirmPayment(
        clientSecret,
        {
          paymentMethodType: 'RevolutPay',
          paymentMethodData: {
            billingDetails,
          },
        },
        { returnURL: CONFIRM_RETURN_URL }
      );

      Alert.alert(
        'Success',
        `The payment was confirmed successfully! currency: ${paymentIntent.currency}`
      );
      console.log('Success from promise', paymentIntent);
    } catch (error) {
      showError(error);
      console.log(
        'Payment confirmation error',
        error instanceof Error ? error.message : String(error)
      );
    }
  };

  const handleSetupPress = async () => {
    const { clientSecret, error: clientSecretError } =
      await fetchClientSecret('setup');

    if (clientSecretError) {
      Alert.alert(`Error`, clientSecretError);
      return;
    }

    try {
      const setupIntent = await confirmSetupIntent(
        clientSecret,
        {
          paymentMethodType: 'RevolutPay',
          paymentMethodData: {
            mandateData: {
              customerAcceptance: {
                online: {
                  ipAddress: '0.0.0.0',
                  userAgent: 'chrome',
                },
              },
            },
          },
        },
        { setupFutureUsage: 'OffSession', returnURL: CONFIRM_RETURN_URL }
      );

      Alert.alert('Success', `Status: ${setupIntent.status}`);
      console.log('Success from promise', setupIntent);
    } catch (error) {
      showError(error);
      console.log(
        'Setup confirmation error',
        error instanceof Error ? error.message : String(error)
      );
    }
  };

  return (
    <>
      <TextInput
        placeholder="E-mail"
        autoCapitalize="none"
        keyboardType="email-address"
        onChange={(value) => setEmail(value.nativeEvent.text)}
        style={styles.input}
      />

      <Button
        variant="primary"
        onPress={handlePayPress}
        title="Pay"
        accessibilityLabel="Pay"
        loading={loadingPayment}
      />

      <Button
        variant="primary"
        onPress={handleSetupPress}
        title="Setup for later"
        accessibilityLabel="Setup for later"
        loading={loadingSetup}
      />
    </>
  );
}

export default function RevolutPayScreen() {
  return (
    <PaymentScreen paymentMethod="revolut_pay">
      <RevolutPayScreenForm />
    </PaymentScreen>
  );
}

const styles = StyleSheet.create({
  cardField: {
    width: '100%',
    height: 50,
    marginVertical: 30,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 20,
  },
  text: {
    marginLeft: 12,
  },
  input: {
    height: 44,
    borderBottomColor: colors.slate,
    borderBottomWidth: 1.5,
    marginBottom: 20,
  },
});
