import { PaymentMethod } from '@stripe/react-native-payments';
import React, { useState } from 'react';
import { Alert, StyleSheet, TextInput, View, Text, Switch } from 'react-native';
import { useConfirmPayment } from '@stripe/react-native-payments';
import Button from '../components/Button';
import PaymentScreen from '../components/PaymentScreen';
import { createPaymentIntent } from '../api/backend';
import { colors } from '../colors';
import { CONFIRM_RETURN_URL } from '../confirmReturnUrl';
import { showError } from '../showError';

type BillingDetails = PaymentMethod.BillingDetails;

function TwintPaymentScreenForm() {
  const [email, setEmail] = useState('');
  const [recurring, setRecurring] = useState(false);
  const { confirmPayment, status } = useConfirmPayment();
  const loading = status === 'loading';

  const fetchPaymentIntentClientSecret = async () => {
    const { clientSecret, error } = await createPaymentIntent({
      email,
      currency: 'chf',
      items: ['id-1'],
      payment_method_types: ['twint'],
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
          paymentMethodType: 'Twint',
          paymentMethodData: {
            billingDetails,
            ...(recurring
              ? {
                  mandateData: {
                    customerAcceptance: {
                      online: {
                        ipAddress: '0.0.0.0',
                        userAgent: 'React Native Stripe Example',
                      },
                    },
                  },
                }
              : {}),
          },
        },
        {
          setupFutureUsage: recurring ? 'OffSession' : undefined,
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
        loading={loading}
        disabled={loading}
      />
      <View style={styles.row}>
        <Switch
          onValueChange={(value) => setRecurring(value)}
          value={recurring}
        />
        <Text style={styles.text}>Recurring payment</Text>
      </View>
    </>
  );
}

export default function TwintPaymentScreen() {
  return (
    <PaymentScreen paymentMethod="twint">
      <TwintPaymentScreenForm />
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
