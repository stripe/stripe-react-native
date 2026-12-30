import {
  BillingDetails,
  useConfirmSetupIntent,
} from '@stripe/stripe-react-native';
import React, { useState } from 'react';
import { Alert, StyleSheet, TextInput } from 'react-native';
import Button from '../components/Button';
import PaymentScreen from '../components/PaymentScreen';
import { createSetupIntent } from '../api/backend';
import { colors } from '../colors';
import { CONFIRM_RETURN_URL } from '../confirmReturnUrl';

export default function TwintSetupFuturePaymentScreen() {
  const [email, setEmail] = useState('');
  const { confirmSetupIntent, loading } = useConfirmSetupIntent();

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

    const { error, setupIntent } = await confirmSetupIntent(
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

    if (error) {
      Alert.alert(`Error code: ${error.code}`, error.message);
      console.log('Setup intent confirmation error', error.message);
    } else if (setupIntent) {
      Alert.alert(
        'Success',
        `Setup intent created. Intent status: ${setupIntent.status}`
      );
    }
  };

  return (
    <PaymentScreen paymentMethod="twint">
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
