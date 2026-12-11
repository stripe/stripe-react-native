import { PaymentIntent } from '@stripe/stripe-react-native';
import React, { useState } from 'react';
import { Alert, StyleSheet, TextInput, View } from 'react-native';
import { useConfirmPayment } from '@stripe/stripe-react-native';
import {
  collectBankAccountForPayment,
  verifyMicrodepositsForPayment,
  type FinancialConnectionsEvent,
  type VerifyMicrodepositsParams,
} from '@stripe/react-native-financial-connections';
import Button from '../components/Button';
import PaymentScreen from '../components/PaymentScreen';
import { createPaymentIntent } from '../api/backend';
import { colors } from '../colors';
import { installedBankClient, sheetError } from '../financialConnectionsClient';

export default function ACHPaymentScreen() {
  const [name, setName] = useState('David Wallace');
  const [email, setEmail] = useState('reactnativestripe@achtest.com');

  const { confirmPayment, loading } = useConfirmPayment();
  const [secret, setSecret] = useState('');
  const [canConfirm, setCanConfirm] = useState(false);

  const [awaitingVerification, setAwaitingVerification] = useState(false);
  const [verificationText, setVerificationText] = useState('32,45');

  const fetchPaymentIntentClientSecret = async () => {
    const { clientSecret, error } = await createPaymentIntent({
      email: email,
      currency: 'usd',
      items: ['id-1'],
      payment_method_types: ['us_bank_account'],
    });
    return { clientSecret, error };
  };

  const handleConfirmPress = async () => {
    const { error, paymentIntent } = await confirmPayment(secret, {
      paymentMethodType: 'USBankAccount',
    });

    if (error) {
      Alert.alert(`Error code: ${error.code}`, error.message);
    } else if (paymentIntent) {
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
      } else if (
        paymentIntent.status === PaymentIntent.Status.RequiresAction &&
        paymentIntent?.nextAction?.type === 'verifyWithMicrodeposits'
      ) {
        setAwaitingVerification(true);
        Alert.alert(
          'Awaiting verification',
          'The payment must be verified. Please provide the verification input values below.'
        );
      } else {
        Alert.alert('Payment status:', paymentIntent.status);
      }
      setCanConfirm(false);
    }
  };

  const handleConfirmManualBankAccountParamsPress = async () => {
    const { clientSecret, error: clientSecretError } =
      await fetchPaymentIntentClientSecret();

    if (clientSecretError) {
      Alert.alert(`Error`, clientSecretError);
      return;
    }

    setSecret(clientSecret);

    const { error, paymentIntent } = await confirmPayment(clientSecret, {
      paymentMethodType: 'USBankAccount',
      paymentMethodData: {
        accountNumber: '000123456789',
        routingNumber: '110000000',
        billingDetails: {
          name: 'David Wallace',
        },
        metadata: {
          order_id: '1234',
          description: 'Test order',
        },
      },
    });

    if (error) {
      Alert.alert(`Error code: ${error.code}`, error.message);
    } else if (paymentIntent) {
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
      } else if (
        paymentIntent.status === PaymentIntent.Status.RequiresAction &&
        paymentIntent?.nextAction?.type === 'verifyWithMicrodeposits'
      ) {
        setAwaitingVerification(true);
        Alert.alert(
          'Awaiting verification',
          'The payment must be verified. Please provide the verification input values below.'
        );
      } else {
        Alert.alert('Payment status:', paymentIntent.status);
      }
    }
  };

  const handleCollectBankAccountPress = async () => {
    const { clientSecret, error: clientSecretError } =
      await fetchPaymentIntentClientSecret();

    if (clientSecretError) {
      Alert.alert(`Error`, clientSecretError);
      return;
    }

    setSecret(clientSecret);

    const onEvent = (event: FinancialConnectionsEvent) => {
      let value = JSON.stringify(event, null, 2);
      console.log(`Received Financial Connections event: ${value}`);
    };

    let paymentIntent:
      | { status: string; nextAction: { type: string } | null }
      | undefined;
    let error: { code: string; message: string } | undefined;
    try {
      paymentIntent = await collectBankAccountForPayment(
        await installedBankClient(),
        clientSecret,
        {
          paymentMethodType: 'USBankAccount',
          paymentMethodData: {
            billingDetails: {
              name,
              email,
            },
          },
          style: 'alwaysLight',
          onEvent: onEvent,
        }
      );
    } catch (caught) {
      error = sheetError(caught);
    }

    if (error) {
      console.log(error);
      Alert.alert(`Error code: ${error.code}`, error.message);
    } else if (paymentIntent) {
      if (paymentIntent.status === PaymentIntent.Status.RequiresConfirmation) {
        Alert.alert(
          'Requires Confirmation',
          "You may now press the first 'Confirm' button."
        );
      } else {
        if (
          paymentIntent.status === PaymentIntent.Status.RequiresAction &&
          paymentIntent?.nextAction?.type === 'verifyWithMicrodeposits'
        ) {
          setAwaitingVerification(true);
        }
        Alert.alert('Payment status:', paymentIntent.status);
      }
      setCanConfirm(true);
    }
  };

  const hanldeVerifyPress = async () => {
    const params: VerifyMicrodepositsParams = verificationText
      .replace(/\s+/g, '')
      .includes(',')
      ? {
          amounts: verificationText.split(',').map((v) => parseInt(v, 10)),
        }
      : { descriptorCode: verificationText };

    let paymentIntent: { status: string } | undefined;
    let error: { code: string; message: string } | undefined;
    try {
      paymentIntent = await verifyMicrodepositsForPayment(
        await installedBankClient(),
        secret,
        params
      );
    } catch (caught) {
      error = sheetError(caught);
    }

    if (error) {
      Alert.alert(`Error code: ${error.code}`, error.message);
    } else if (paymentIntent) {
      Alert.alert('Payment status:', paymentIntent.status);
      setAwaitingVerification(false);
    }
  };

  return (
    <PaymentScreen>
      <View>
        <TextInput
          placeholder="Name"
          defaultValue="David Wallace"
          onChange={(value) => setName(value.nativeEvent.text)}
          style={styles.input}
        />
        <TextInput
          defaultValue="reactnativestripe@achtest.com"
          onChange={(value) => setEmail(value.nativeEvent.text)}
          style={styles.input}
        />
        <Button
          variant="primary"
          onPress={handleCollectBankAccountPress}
          title="Collect bank account"
          accessibilityLabel="Collect bank account"
        />
        <Button
          variant="primary"
          onPress={handleConfirmPress}
          title="Confirm"
          disabled={!canConfirm}
          accessibilityLabel="Confirm"
          loading={loading}
        />
        <Button
          variant="primary"
          onPress={handleConfirmManualBankAccountParamsPress}
          title="Confirm (pass bank account details directly)"
          accessibilityLabel="Confirm-manual"
          loading={loading}
        />
      </View>
      {awaitingVerification && (
        <View>
          <TextInput
            placeholder="Descriptor code or comma-separated amounts"
            onChange={(value) => setVerificationText(value.nativeEvent.text)}
            style={styles.input}
          />
          <Button
            variant="primary"
            onPress={hanldeVerifyPress}
            title="Verify microdeposit"
            accessibilityLabel="Verify microdeposit"
          />
        </View>
      )}
    </PaymentScreen>
  );
}

const styles = StyleSheet.create({
  button: {
    padding: 8,
  },
  input: {
    height: 44,
    borderBottomColor: colors.slate,
    borderBottomWidth: 1.5,
    marginBottom: 20,
  },
  link: { color: 'blue' },
});
