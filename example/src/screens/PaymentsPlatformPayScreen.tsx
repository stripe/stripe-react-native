import { CanceledError } from '@stripe/react-native-core';
import {
  PlatformPay,
  useCreatePlatformPayPaymentMethod,
} from '@stripe/react-native-payments';
import React, { useState } from 'react';
import { Alert, Platform, Text } from 'react-native';
import Button from '../components/Button';
import PaymentScreen from '../components/PaymentScreen';

function PaymentsPlatformPayForm() {
  const { createPlatformPayPaymentMethod, status, error } =
    useCreatePlatformPayPaymentMethod();
  const [paymentMethodId, setPaymentMethodId] = useState<string | null>(null);
  const [canceled, setCanceled] = useState(false);

  return (
    <>
      {status === 'error' && error ? <Text>{error.message}</Text> : null}
      {canceled ? <Text>Canceled</Text> : null}
      {paymentMethodId ? <Text>PaymentMethod: {paymentMethodId}</Text> : null}
      <Button
        variant="primary"
        title="Save wallet payment method"
        disabled={status === 'loading'}
        onPress={async () => {
          setCanceled(false);
          setPaymentMethodId(null);
          try {
            const { paymentMethod } = await createPlatformPayPaymentMethod(
              Platform.OS === 'ios'
                ? {
                    applePay: {
                      cartItems: [
                        {
                          label: 'Example, Inc.',
                          amount: '0.00',
                          paymentType: PlatformPay.PaymentType
                            .Immediate as const,
                        },
                      ],
                      merchantCountryCode: 'US',
                      currencyCode: 'USD',
                    },
                  }
                : {
                    googlePay: {
                      testEnv: true,
                      merchantCountryCode: 'US',
                      currencyCode: 'USD',
                      merchantName: 'Example, Inc.',
                      amount: 0,
                    },
                  }
            );
            setPaymentMethodId(paymentMethod.id);
          } catch (caught) {
            if (caught instanceof CanceledError) {
              setCanceled(true);
              return;
            }
            const message =
              caught instanceof Error ? caught.message : 'The operation failed';
            Alert.alert('Failed', message);
          }
        }}
      />
    </>
  );
}

export default function PaymentsPlatformPayScreen() {
  return (
    <PaymentScreen>
      <PaymentsPlatformPayForm />
    </PaymentScreen>
  );
}
