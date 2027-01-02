import { PaymentMethod } from '@stripe/react-native-payments';
import { PaymentIntent } from '@stripe/react-native-payments';
import React, { useState } from 'react';
import { Alert, StyleSheet, TextInput, View, Text, Switch } from 'react-native';
import { useConfirmPayment } from '@stripe/react-native-payments';
import Button from '../components/Button';
import PaymentScreen from '../components/PaymentScreen';
import { createPaymentIntent } from '../api/backend';
import { colors } from '../colors';
import { showError } from '../showError';

type BillingDetails = PaymentMethod.BillingDetails;

function SepaPaymentScreenForm() {
  const [email, setEmail] = useState('');
  const { confirmPayment, status } = useConfirmPayment();
  const loading = status === 'loading';
  const [iban, setIban] = useState('');
  const [saveIban, setSaveIban] = useState(false);
  const [canPay, setCanPay] = useState(true);

  const fetchPaymentIntentClientSecret = async () => {
    const { clientSecret, error } = await createPaymentIntent({
      email,
      currency: 'eur',
      items: ['id-1'],
      payment_method_types: ['sepa_debit'],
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
      email: email,
    };
    setCanPay(false);
    try {
      const paymentIntent = await confirmPayment(
        clientSecret,
        {
          paymentMethodType: 'SepaDebit',
          paymentMethodData: { billingDetails, iban },
        },
        { setupFutureUsage: saveIban ? 'OffSession' : undefined }
      );

      if (paymentIntent.status === PaymentIntent.Status.Processing) {
        Alert.alert(
          'Processing',
          `The debit has been successfully submitted and is now processing.`
        );
      } else if (paymentIntent.status === PaymentIntent.Status.Succeeded) {
        Alert.alert(
          'Success',
          `The payment was confirmed successfully! currency: ${paymentIntent.currency}`
        );
      } else {
        Alert.alert('Payment status:', paymentIntent.status);
      }
    } catch (error) {
      showError(error);
    } finally {
      setCanPay(true);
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
      <TextInput
        autoCapitalize="characters"
        placeholder="Iban"
        onChange={(value) => setIban(value.nativeEvent.text.toLowerCase())}
        style={styles.input}
      />
      <Button
        variant="primary"
        onPress={handlePayPress}
        title="Pay"
        disabled={!canPay}
        accessibilityLabel="Pay"
        loading={loading}
      />
      <View style={styles.row}>
        <Switch
          onValueChange={(value) => setSaveIban(value)}
          value={saveIban}
        />
        <Text style={styles.text}>Save IBAN during payment</Text>
      </View>
    </>
  );
}

export default function SepaPaymentScreen() {
  return (
    <PaymentScreen>
      <SepaPaymentScreenForm />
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
