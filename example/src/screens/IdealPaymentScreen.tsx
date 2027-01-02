import { PaymentMethod } from '@stripe/react-native-payments';
import React, { useState } from 'react';
import { Alert, StyleSheet, TextInput, View, Text, Switch } from 'react-native';
import { Picker } from '@react-native-picker/picker';
import { useConfirmPayment } from '@stripe/react-native-payments';
import Button from '../components/Button';
import PaymentScreen from '../components/PaymentScreen';
import { createPaymentIntent } from '../api/backend';
import { colors } from '../colors';
import { CONFIRM_RETURN_URL } from '../confirmReturnUrl';
import { showError } from '../showError';

type BillingDetails = PaymentMethod.BillingDetails;

function IdealPaymentScreenForm() {
  const [email, setEmail] = useState('');
  const { confirmPayment, status } = useConfirmPayment();
  const loading = status === 'loading';
  const [bankName, setBankName] = useState<string | undefined>();
  const [saveIban, setSaveIban] = useState(false);

  const fetchPaymentIntentClientSecret = async () => {
    const { clientSecret, error } = await createPaymentIntent({
      email,
      currency: 'eur',
      items: ['id-1'],
      payment_method_types: ['ideal'],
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
      email: 'john@example.com',
    };

    try {
      const paymentIntent = await confirmPayment(
        clientSecret,
        {
          paymentMethodType: 'Ideal',
          paymentMethodData: {
            billingDetails,
            bankName,
          },
        },
        {
          setupFutureUsage: saveIban ? 'OffSession' : undefined,
          returnURL: CONFIRM_RETURN_URL,
        }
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

  return (
    <>
      <TextInput
        autoCapitalize="none"
        placeholder="E-mail"
        keyboardType="email-address"
        onChange={(value) => setEmail(value.nativeEvent.text)}
        style={styles.input}
      />
      <Picker
        selectedValue={bankName}
        onValueChange={(itemValue) => setBankName(itemValue)}
      >
        <Picker.Item label="Optional - choose your bank" />
        <Picker.Item label="ABN Amro" value="abn_amro" />
        <Picker.Item label="ASN Bank" value="asn_bank" />
        <Picker.Item label="bunq B.V." value="bunq" />
        <Picker.Item label="Handelsbanken" value="handelsbanken" />
        <Picker.Item label="ING Bank" value="ing" />
        <Picker.Item label="Knab" value="knab" />
        <Picker.Item label="Moneyou" value="moneyou" />
        <Picker.Item label="Rabobank" value="rabobank" />
        <Picker.Item label="Regiobank" value="regiobank" />
        <Picker.Item label="Revolut" value="revolut" />
        <Picker.Item label="SNS Bank" value="sns_bank" />
        <Picker.Item label="Triodos Bank" value="triodos_bank" />
        <Picker.Item label="Van Lanschot" value="van_lanschot" />
      </Picker>
      <Button
        variant="primary"
        onPress={handlePayPress}
        title="Pay"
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

export default function IdealPaymentScreen() {
  return (
    <PaymentScreen>
      <IdealPaymentScreenForm />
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
