import {
  AuBECSDebitForm,
  AuBECSDebitFormComponent,
  useConfirmSetupIntent,
} from '@stripe/react-native-payments';
import React, { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import Button from '../components/Button';
import PaymentScreen from '../components/PaymentScreen';
import { createSetupIntent } from '../api/backend';
import { showError } from '../showError';

function AuBECSDebitSetupPaymentScreenForm() {
  const [formDetails, setFormDetails] =
    useState<AuBECSDebitFormComponent.FormDetails>();
  const { confirmSetupIntent, status } = useConfirmSetupIntent();
  const loading = status === 'loading';

  const createSetupIntentOnBackend = async (customerEmail: string) => {
    const { clientSecret } = await createSetupIntent({
      email: customerEmail,
      payment_method_types: ['au_becs_debit'],
    });

    return clientSecret;
  };

  const handlePayPress = async () => {
    if (!formDetails) {
      return;
    }
    const clientSecret = await createSetupIntentOnBackend(formDetails.email);

    try {
      const setupIntent = await confirmSetupIntent(clientSecret, {
        paymentMethodType: 'AuBecsDebit',
        paymentMethodData: {
          formDetails,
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
      <AuBECSDebitForm
        style={styles.form}
        onComplete={(value) => setFormDetails(value)}
        companyName="test"
        formStyle={{
          borderWidth: 2.5,
          backgroundColor: '#ffffff',
          borderColor: '#D3D3D3',
          borderRadius: 10.9,
          textColor: '#000000',
          fontSize: 20,
          placeholderColor: '#D3D3D3',
          textErrorColor: '#ff0000',
        }}
      />

      <View style={styles.buttonContainer}>
        <Button
          disabled={!formDetails}
          title="Save"
          variant="primary"
          onPress={handlePayPress}
          loading={loading}
        />
      </View>
    </>
  );
}

export default function AuBECSDebitSetupPaymentScreen() {
  return (
    <PaymentScreen paymentMethod="au_becs_debit">
      <AuBECSDebitSetupPaymentScreenForm />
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
