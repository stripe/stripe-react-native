import { PaymentMethod } from '@stripe/react-native-payments';
import React, { useState } from 'react';
import { Alert, StyleSheet, TextInput } from 'react-native';
import { useConfirmSetupIntent } from '@stripe/react-native-payments';
import Button from '../components/Button';
import PaymentScreen from '../components/PaymentScreen';
import { createSetupIntent } from '../api/backend';
import { colors } from '../colors';
import { showError } from '../showError';

type BillingDetails = PaymentMethod.BillingDetails;

function SepaSetupFuturePaymentScreenForm() {
  const [email, setEmail] = useState('');
  const [iban, setIban] = useState('');
  const { confirmSetupIntent, status } = useConfirmSetupIntent();
  const loading = status === 'loading';

  const createSetupIntentOnBackend = async (customerEmail: string) => {
    const { clientSecret } = await createSetupIntent({
      email: customerEmail,
      payment_method_types: ['sepa_debit'],
    });

    return clientSecret;
  };

  const handlePayPress = async () => {
    const clientSecret = await createSetupIntentOnBackend(email);

    const billingDetails: BillingDetails = {
      name: 'John Doe',
      email: email,
    };

    try {
      const setupIntent = await confirmSetupIntent(clientSecret, {
        paymentMethodType: 'SepaDebit',
        paymentMethodData: {
          billingDetails,
          iban,
        },
      });

      Alert.alert(
        'Success',
        `Setup intent created. Intent status: ${setupIntent.status}`
      );
    } catch (error) {
      showError(error);
      console.log(
        'Setup intent confirmation error',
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
      <TextInput
        autoCapitalize="characters"
        placeholder="Iban"
        onChange={(value) => setIban(value.nativeEvent.text.toLowerCase())}
        style={styles.input}
      />
      <Button
        variant="primary"
        onPress={handlePayPress}
        title="Save IBAN"
        loading={loading}
      />
    </>
  );
}

export default function SepaSetupFuturePaymentScreen() {
  return (
    <PaymentScreen>
      <SepaSetupFuturePaymentScreenForm />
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
