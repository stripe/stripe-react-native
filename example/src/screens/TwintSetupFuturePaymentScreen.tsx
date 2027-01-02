import { PaymentMethod } from '@stripe/react-native-payments';
import { useConfirmSetupIntent } from '@stripe/react-native-payments';
import React, { useState } from 'react';
import { Alert, StyleSheet, TextInput } from 'react-native';
import Button from '../components/Button';
import PaymentScreen from '../components/PaymentScreen';
import { createSetupIntent } from '../api/backend';
import { colors } from '../colors';
import { CONFIRM_RETURN_URL } from '../confirmReturnUrl';
import { showError } from '../showError';

type BillingDetails = PaymentMethod.BillingDetails;

function TwintSetupFuturePaymentScreenForm() {
  const [email, setEmail] = useState('');
  const { confirmSetupIntent, status } = useConfirmSetupIntent();
  const loading = status === 'loading';

  const createSetupIntentOnBackend = async (customerEmail: string) => {
    const { clientSecret } = await createSetupIntent({
      email: customerEmail,
      payment_method_types: ['twint'],
    });

    return clientSecret;
  };

  const handlePayPress = async () => {
    const clientSecret = await createSetupIntentOnBackend(email);

    const billingDetails: BillingDetails = {
      name: 'John Doe',
      email,
    };

    try {
      const setupIntent = await confirmSetupIntent(
        clientSecret,
        {
          paymentMethodType: 'Twint',
          paymentMethodData: {
            billingDetails,
            mandateData: {
              customerAcceptance: {
                online: {
                  ipAddress: '0.0.0.0',
                  userAgent: 'React Native Stripe Example',
                },
              },
            },
          },
        },
        { returnURL: CONFIRM_RETURN_URL }
      );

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

      <Button
        variant="primary"
        onPress={handlePayPress}
        title="Save"
        loading={loading}
        disabled={loading}
      />
    </>
  );
}

export default function TwintSetupFuturePaymentScreen() {
  return (
    <PaymentScreen paymentMethod="twint">
      <TwintSetupFuturePaymentScreenForm />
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
