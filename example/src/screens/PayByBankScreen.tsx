import { PaymentMethod } from '@stripe/react-native-payments';
import React, { useState } from 'react';
import { Alert, StyleSheet, TextInput } from 'react-native';
import { useConfirmPayment } from '@stripe/react-native-payments';
import Button from '../components/Button';
import PaymentScreen from '../components/PaymentScreen';
import { createPaymentIntent } from '../api/backend';
import { colors } from '../colors';
import { showError } from '../showError';

type BillingDetails = PaymentMethod.BillingDetails;

function PayByBankScreenForm() {
  const [email, setEmail] = useState('');
  const { confirmPayment, status: paymentStatus } = useConfirmPayment();
  const loadingPayment = paymentStatus === 'loading';

  const fetchClientSecret = async () => {
    const { clientSecret, error } = await createPaymentIntent({
      email,
      currency: 'gbp',
      payment_method_types: ['pay_by_bank'],
    });

    return { clientSecret, error };
  };

  const handlePayPress = async () => {
    const { clientSecret, error: clientSecretError } =
      await fetchClientSecret();

    if (clientSecretError) {
      Alert.alert(`Error`, clientSecretError);
      return;
    }

    const billingDetails: BillingDetails = {
      name: 'John Doe',
      email,
    };

    // For Pay by Bank, leave the Android return URL unset so stripe-android's
    // DefaultReturnUrl and StripeBrowserProxyReturnActivity can relay the Custom Tab
    // result back to PaymentLauncher. Setting this routes `urlScheme://safepay`
    // directly to the React Native activity and bypasses that relay.
    try {
      const paymentIntent = await confirmPayment(clientSecret, {
        paymentMethodType: 'PayByBank',
        paymentMethodData: {
          billingDetails,
        },
      });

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
    </>
  );
}

export default function PayByBankScreen() {
  return (
    <PaymentScreen paymentMethod="pay_by_bank">
      <PayByBankScreenForm />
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
