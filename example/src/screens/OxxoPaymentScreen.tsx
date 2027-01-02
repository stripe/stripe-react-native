import { PaymentMethod } from '@stripe/react-native-payments';
import { PaymentIntent } from '@stripe/react-native-payments';
import React, { useState } from 'react';
import { Alert, StyleSheet, TextInput } from 'react-native';
import { useConfirmPayment } from '@stripe/react-native-payments';
import Button from '../components/Button';
import PaymentScreen from '../components/PaymentScreen';
import { createPaymentIntent } from '../api/backend';
import { colors } from '../colors';
import { CONFIRM_RETURN_URL } from '../confirmReturnUrl';
import { showError } from '../showError';

type BillingDetails = PaymentMethod.BillingDetails;

function OxxoPaymentScreenForm() {
  const [email, setEmail] = useState('');
  const { confirmPayment, status } = useConfirmPayment();
  const loading = status === 'loading';

  const fetchPaymentIntentClientSecret = async () => {
    const { clientSecret, error } = await createPaymentIntent({
      email,
      currency: 'mxn',
      items: ['id-1'],
      payment_method_types: ['oxxo'],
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

    const billingDetails: BillingDetails = {
      name: 'John Doe',
      email,
    };

    try {
      const paymentIntent = await confirmPayment(
        clientSecret,
        {
          paymentMethodType: 'Oxxo',
          paymentMethodData: { billingDetails },
        },
        { returnURL: CONFIRM_RETURN_URL }
      );

      if (paymentIntent.status === PaymentIntent.Status.RequiresAction) {
        Alert.alert(
          'Success',
          `The OXXO voucher was created successfully. Awaiting payment from customer.`
        );
      } else {
        Alert.alert('Payment intent status:', paymentIntent.status);
      }
    } catch (error) {
      showError(error);
      console.log(
        'Payment confirmation error',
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
    </>
  );
}

export default function OxxoPaymentScreen() {
  return (
    <PaymentScreen paymentMethod="oxxo">
      <OxxoPaymentScreenForm />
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
