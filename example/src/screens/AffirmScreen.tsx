import type { PaymentMethod } from '@stripe/react-native-payments';
import React, { useState } from 'react';
import { Alert, TextInput, StyleSheet } from 'react-native';
import {
  useConfirmPayment,
  useCreatePaymentMethod,
} from '@stripe/react-native-payments';
import Button from '../components/Button';
import PaymentScreen from '../components/PaymentScreen';
import { createPaymentIntent } from '../api/backend';
import { colors } from '../colors';
import { CONFIRM_RETURN_URL } from '../confirmReturnUrl';
import { showError } from '../showError';

function AffirmScreenForm() {
  const [email, setEmail] = useState('');
  const { confirmPayment, status } = useConfirmPayment();
  const loading = status === 'loading';
  const { createPaymentMethod } = useCreatePaymentMethod();

  const fetchPaymentIntentClientSecret = async () => {
    const { clientSecret, error } = await createPaymentIntent({
      email,
      currency: 'usd',
      items: ['id-5'],
      payment_method_types: ['affirm'],
    });

    return { clientSecret, error };
  };

  const handlePayPress = async () => {
    const { clientSecret, error: clientSecretError } =
      await fetchPaymentIntentClientSecret();

    if (clientSecretError) {
      Alert.alert(`Error`, clientSecretError);
      return;
    }

    const billingDetails = {
      email: email,
      name: 'Jane Doe',
      address: {
        city: 'San Francisco',
        country: 'US',
        line1: '123 Market St',
        postalCode: '94103',
        state: 'California',
      },
    };

    const shippingDetails: PaymentMethod.ShippingDetails = {
      address: {
        city: 'Houston',
        country: 'US',
        line1: '1459 Circle Drive',
        postalCode: '77063',
        state: 'Texas',
      },
      name: 'John Doe',
    };

    try {
      const paymentIntent = await confirmPayment(
        clientSecret,
        {
          paymentMethodType: 'Affirm',
          paymentMethodData: {
            billingDetails,
            shippingDetails,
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

  const handleCreatePaymentMethodPress = async () => {
    try {
      const paymentMethod = await createPaymentMethod({
        paymentMethodType: 'Affirm',
      });
      Alert.alert('Success', `Payment method id: ${paymentMethod?.id}`);
    } catch (error) {
      showError(error);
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
        onPress={handleCreatePaymentMethodPress}
        title="Create payment method"
        accessibilityLabel="Create payment method"
        loading={loading}
      />
    </>
  );
}

export default function AffirmScreen() {
  return (
    <PaymentScreen>
      <AffirmScreenForm />
    </PaymentScreen>
  );
}

const styles = StyleSheet.create({
  input: {
    height: 44,
    borderBottomColor: colors.slate,
    borderBottomWidth: 1.5,
    marginBottom: 20,
  },
});
