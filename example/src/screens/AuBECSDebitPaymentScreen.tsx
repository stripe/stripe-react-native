import React, { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import PaymentScreen from '../components/PaymentScreen';
import {
  AuBECSDebitForm,
  useConfirmPayment,
  AuBECSDebitFormComponent,
  PaymentIntent,
} from '@stripe/react-native-payments';
import Button from '../components/Button';
import { createPaymentIntent } from '../api/backend';
import { showError } from '../showError';

function AuBECSDebitPaymentScreenForm() {
  const [formDetails, setFormDetails] =
    useState<AuBECSDebitFormComponent.FormDetails>();
  const { confirmPayment, status } = useConfirmPayment();
  const loading = status === 'loading';
  const [canPay, setCanPay] = useState(true);

  const fetchPaymentIntentClientSecret = async () => {
    const { clientSecret } = await createPaymentIntent({
      email: formDetails?.email,
      currency: 'aud',
      items: ['id-1'],
      payment_method_types: ['au_becs_debit'],
    });

    return clientSecret;
  };

  const onPressPay = async () => {
    if (!formDetails) {
      return;
    }

    const clientSecret = await fetchPaymentIntentClientSecret();
    setCanPay(false);
    try {
      const paymentIntent = await confirmPayment(clientSecret, {
        paymentMethodType: 'AuBecsDebit',
        paymentMethodData: {
          formDetails,
        },
      });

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
      console.log(
        'Payment confirmation error',
        error instanceof Error ? error.message : String(error)
      );
    } finally {
      setCanPay(true);
    }
  };

  return (
    <>
      <AuBECSDebitForm
        style={styles.form}
        onComplete={(value) => {
          console.log('Completed form', value);
          setFormDetails(value);
        }}
        companyName="company"
        formStyle={{ fontSize: 20 }}
      />

      <View style={styles.buttonContainer}>
        <Button
          disabled={!formDetails || !canPay}
          title="Pay"
          accessibilityLabel="Pay"
          variant="primary"
          onPress={onPressPay}
          loading={loading}
        />
      </View>
    </>
  );
}

export default function AuBECSDebitPaymentScreen() {
  return (
    <PaymentScreen paymentMethod="au_becs_debit">
      <AuBECSDebitPaymentScreenForm />
    </PaymentScreen>
  );
}

const styles = StyleSheet.create({
  buttonContainer: {
    marginTop: 30,
  },
  form: {
    width: '100%',
    height: 400,
  },
});
