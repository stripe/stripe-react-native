import {
  createStripeClient,
  installStripeClient,
} from '@stripe/react-native-core';
import { createCheckout } from '@stripe/react-native-payments/checkout';
import type { CheckoutController } from '@stripe/react-native-payments/checkout';
import React, { useEffect, useState } from 'react';
import { Alert, Text } from 'react-native';
import Button from '../components/Button';
import PaymentScreen from '../components/PaymentScreen';
import {
  createCheckoutSession,
  fetchCheckoutPublishableKey,
} from './Checkout/backend';
import {
  buildSessionParameters,
  defaultPlaygroundSettings,
} from './Checkout/playgroundConfig';

function PaymentsCheckoutForm() {
  const [checkout, setCheckout] = useState<CheckoutController | null>(null);
  const [status, setStatus] = useState('idle');
  const [paymentOption, setPaymentOption] = useState('none');
  const [result, setResult] = useState<string | null>(null);
  const mounted = React.useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      checkout?.destroy();
    };
  }, [checkout]);

  useEffect(() => {
    if (checkout == null) {
      return;
    }
    const timer = setInterval(() => {
      setStatus(checkout.status);
      setPaymentOption(checkout.session.paymentOption?.label ?? 'none');
    }, 250);
    return () => clearInterval(timer);
  }, [checkout]);

  return (
    <>
      <Text>Status: {status}</Text>
      <Text>Payment option: {paymentOption}</Text>
      {result ? <Text>{result}</Text> : null}
      <Button
        variant="primary"
        title="Create Checkout Session"
        onPress={async () => {
          setResult(null);
          setStatus('creating');
          try {
            const publishableKey = await fetchCheckoutPublishableKey();
            const client = createStripeClient({
              publishableKey,
              iosMerchantIdentifier: 'merchant.com.stripe.react.native',
              iosUrlScheme: 'com.stripe.react.native',
            });
            await installStripeClient(client);
            const clientSecret = await createCheckoutSession(
              buildSessionParameters(defaultPlaygroundSettings)
            );
            const next = await createCheckout(client, {
              clientSecret,
              returnURL: 'com.stripe.react.native://safepay',
              merchantDisplayName: 'Stripe Shop',
              paymentElement: {},
            });
            try {
              await next.updateShippingAddress({
                name: 'Jenny Rosen',
                address: {
                  country: 'US',
                  line1: '510 Townsend St',
                  city: 'San Francisco',
                  state: 'CA',
                  postalCode: '94103',
                },
              });
            } catch (error) {
              await next.destroy();
              throw error;
            }
            if (!mounted.current) {
              await next.destroy();
              return;
            }
            setCheckout(next);
            setStatus(next.status);
          } catch (error) {
            setStatus('error');
            Alert.alert(
              'Failed',
              error instanceof Error ? error.message : 'The operation failed'
            );
          }
        }}
      />
      <Button
        title="Present Payment Element"
        disabled={checkout == null}
        onPress={async () => {
          try {
            await checkout?.paymentElement?.present();
          } catch (error) {
            Alert.alert(
              'Failed',
              error instanceof Error ? error.message : 'The operation failed'
            );
          }
        }}
      />
      <Button
        title="Confirm"
        disabled={checkout == null}
        onPress={async () => {
          if (checkout == null) {
            return;
          }
          const confirmation = await checkout.confirm();
          if (confirmation.status === 'succeeded') {
            setResult(`succeeded:${confirmation.paymentStatus}`);
          } else if (confirmation.status === 'canceled') {
            setResult('canceled');
          } else {
            setResult(`failed:${confirmation.error.message}`);
          }
          setStatus(checkout.status);
        }}
      />
    </>
  );
}

export default function PaymentsCheckoutScreen() {
  return (
    <PaymentScreen>
      <PaymentsCheckoutForm />
    </PaymentScreen>
  );
}
