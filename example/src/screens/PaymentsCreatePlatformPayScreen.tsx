import { useStripeClient } from '@stripe/react-native-core';
import {
  PlatformPay,
  PlatformPayButton,
  usePlatformPay,
} from '@stripe/react-native-payments';
import { PaymentSheet } from '@stripe/stripe-react-native';
import React, { useRef, useState } from 'react';
import { Alert, Platform, Text } from 'react-native';
import Button from '../components/Button';
import PaymentScreen from '../components/PaymentScreen';
import * as backend from '../api/backend';

function PaymentsCreatePlatformPayForm() {
  const client = useStripeClient();
  const [resultText, setResultText] = useState('none');
  const failNext = useRef(false);
  const throwShipping = useRef(false);
  const platformPay = usePlatformPay({
    getConfiguration: async () => ({
      intent: {
        mode: {
          type: 'payment',
          amount: 5099,
          currencyCode: 'USD',
          captureMethod: PaymentSheet.CaptureMethod.Automatic,
        },
        onConfirm: async () => {
          if (failNext.current) {
            return {
              error: {
                code: 'Failed',
                message: 'The server refused the payment.',
              },
            };
          }
          const { clientSecret, error } =
            await backend.createPaymentIntentForPaymentSheet({});
          if (error || !clientSecret) {
            return {
              error: {
                code: 'Failed',
                message: error ?? 'The server did not return a client secret.',
              },
            };
          }
          return { clientSecret };
        },
      },
      applePay: {
        merchantCountryCode: 'US',
        currencyCode: 'USD',
        cartItems: [
          {
            label: 'Example, Inc.',
            amount: '50.99',
            paymentType: PlatformPay.PaymentType.Immediate,
          },
        ],
        requiredShippingAddressFields: [PlatformPay.ContactField.PostalAddress],
        shippingMethods: [
          {
            identifier: 'standard',
            label: 'Standard',
            detail: 'Arrives in 5 days',
            amount: '0.00',
          },
        ],
        onShippingContactSelected: async () => {
          if (throwShipping.current) {
            throw new Error('We don’t ship there.');
          }
          return {
            cartItems: [
              {
                label: 'Example, Inc.',
                amount: '55.99',
                paymentType: PlatformPay.PaymentType.Immediate,
              },
            ],
          };
        },
      },
      googlePay: {
        testEnv: true,
        merchantCountryCode: 'US',
        currencyCode: 'USD',
        merchantName: 'Example, Inc.',
      },
    }),
  });

  if (!client) {
    return <Text>Mount StripeClientProvider first.</Text>;
  }

  return (
    <>
      <Text testID="payments_create_platform_pay_result">{resultText}</Text>
      {platformPay.status === 'error' && platformPay.error ? (
        <Text>{platformPay.error.message}</Text>
      ) : null}
      <Text>
        {Platform.OS === 'ios'
          ? `Apple Pay supported: ${String(platformPay.supported)}`
          : `Google Pay supported: ${String(platformPay.supported)}`}
      </Text>
      <Button
        variant="primary"
        title="Fail the next server confirm"
        onPress={() => {
          failNext.current = true;
        }}
      />
      <Button
        variant="primary"
        title="Throw on the next shipping address"
        onPress={() => {
          throwShipping.current = true;
        }}
      />
      {platformPay.status === 'ready' || platformPay.status === 'presenting' ? (
        <PlatformPayButton
          platformPay={platformPay}
          type="pay"
          style={{ height: 48, width: '100%' }}
          onComplete={(result) => {
            if (result.status === 'failed') {
              setResultText(`failed:${result.error.message}`);
              Alert.alert('Failed', result.error.message);
              return;
            }
            setResultText(result.status);
          }}
        />
      ) : null}
    </>
  );
}

export default function PaymentsCreatePlatformPayScreen() {
  return (
    <PaymentScreen>
      <PaymentsCreatePlatformPayForm />
    </PaymentScreen>
  );
}
