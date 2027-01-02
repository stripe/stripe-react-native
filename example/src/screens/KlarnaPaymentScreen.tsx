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

function KlarnaPaymentScreenForm() {
  const [email, setEmail] = useState('');
  const { confirmPayment, status } = useConfirmPayment();
  const loading = status === 'loading';
  const { confirmSetupIntent, status: setupStatus } = useConfirmSetupIntent();
  const setupLoading = setupStatus === 'loading';

  const fetchClientSecret = async (intentType: 'setup' | 'payment') => {
    const { clientSecret, error } = await (
      intentType === 'setup' ? createSetupIntent : createPaymentIntent
    )({
      email,
      currency: 'usd',
      items: ['id-1'],
      payment_method_types: ['klarna'],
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

    try {
      const paymentIntent = await confirmPayment(
        clientSecret,
        {
          paymentMethodType: 'Klarna',
          paymentMethodData: {
            shippingDetails: {
              address: {
                city: 'Houston',
                country: 'US',
                line1: '1459  Circle Drive',
                state: 'Texas',
                postalCode: '77063',
              },
              email: 'myemail@s.com',
              name: 'John Doe',
            },
            billingDetails: {
              email: 'stripe@test.com',
              address: {
                country: 'US',
              },
            },
          },
        },
        { returnURL: CONFIRM_RETURN_URL }
      );

      Alert.alert(
        'Success',
        `The payment was confirmed successfully! currency: ${paymentIntent.currency}`
      );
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
          paymentMethodType: 'Klarna',
          paymentMethodData: {
            mandateData: {
              customerAcceptance: {
                online: {
                  ipAddress: '1.1.1.1',
                  userAgent: 'my-agent',
                },
              },
            },
            shippingDetails: {
              address: {
                city: 'Houston',
                country: 'US',
                line1: '1459  Circle Drive',
                state: 'Texas',
                postalCode: '77063',
              },
              email: 'myemail@s.com',
              name: 'John Doe',
            },
          },
        },
        { returnURL: CONFIRM_RETURN_URL }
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
        autoCapitalize="none"
        placeholder="E-mail"
        keyboardType="email-address"
        onChange={(value) => setEmail(value.nativeEvent.text)}
        style={styles.input}
      />

      <Button
        variant="primary"
        onPress={handlePayPress}
        title="Pay"
        accessibilityLabel="Pay"
        loading={loading}
      />

      <Button
        variant="primary"
        onPress={handleSetupPress}
        title="Setup"
        accessibilityLabel="Setup"
        loading={setupLoading}
      />
    </>
  );
}

export default function KlarnaPaymentScreen() {
  return (
    <PaymentScreen>
      <KlarnaPaymentScreenForm />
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
    marginBottom: 20,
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
