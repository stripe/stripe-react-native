import {
  createStripeClient,
  installStripeClient,
} from '@stripe/react-native-core';
import {
  CheckoutCurrencySelectorElementView,
  CheckoutExpressCheckoutElementView,
  CheckoutPaymentElementView,
  useCheckout,
} from '@stripe/react-native-payments/checkout';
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
  const [client, setClient] = useState<ReturnType<
    typeof createStripeClient
  > | null>(null);
  const [result, setResult] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const publishableKey = await fetchCheckoutPublishableKey();
        const next = createStripeClient({
          publishableKey,
          iosMerchantIdentifier: 'merchant.com.stripe.react.native',
          iosUrlScheme: 'com.stripe.react.native',
        });
        await installStripeClient(next);
        if (!cancelled) {
          setClient(next);
        }
      } catch (error) {
        Alert.alert(
          'Failed',
          error instanceof Error ? error.message : 'The operation failed'
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const shippingApplied = React.useRef(false);
  const checkout = useCheckout({
    client: client ?? undefined,
    enabled: client != null,
    getConfiguration: async () => {
      const clientSecret = await createCheckoutSession(
        buildSessionParameters({
          ...defaultPlaygroundSettings,
          automaticPaymentMethods: true,
        })
      );
      return {
        clientSecret,
        returnURL: 'com.stripe.react.native://safepay',
        merchantDisplayName: 'Stripe Shop',
        paymentElement: {},
        currencySelectorElement: {},
        expressCheckoutElement: {
          onResult: (expressResult) => {
            if (expressResult.status === 'succeeded') {
              setResult(`succeeded:${expressResult.paymentStatus}`);
            } else if (expressResult.status === 'canceled') {
              setResult('canceled');
            } else {
              setResult(`failed:${expressResult.error.message}`);
            }
          },
        },
      };
    },
  });

  useEffect(() => {
    if (checkout.status !== 'ready' || shippingApplied.current) {
      return;
    }
    shippingApplied.current = true;
    checkout
      .updateShippingAddress({
        name: 'Jenny Rosen',
        address: {
          country: 'US',
          line1: '510 Townsend St',
          city: 'San Francisco',
          state: 'CA',
          postalCode: '94103',
        },
      })
      .catch((error: unknown) => {
        shippingApplied.current = false;
        Alert.alert(
          'Failed',
          error instanceof Error ? error.message : 'The operation failed'
        );
      });
  }, [checkout]);

  return (
    <>
      <Text>Status: {checkout.status}</Text>
      <Text>
        Payment option: {checkout.session?.paymentOption?.label ?? 'none'}
      </Text>
      {checkout.error ? <Text>{checkout.error.message}</Text> : null}
      {result ? <Text>{result}</Text> : null}
      {checkout.currencySelectorElement ? (
        <CheckoutCurrencySelectorElementView
          element={checkout.currencySelectorElement}
        />
      ) : null}
      {checkout.expressCheckoutElement ? (
        <CheckoutExpressCheckoutElementView
          element={checkout.expressCheckoutElement}
          testID="express-checkout"
        />
      ) : checkout.status === 'ready' ||
        checkout.status === 'updating' ||
        checkout.status === 'confirming' ? (
        <Text testID="express-checkout-none">Express Checkout: none</Text>
      ) : null}
      {checkout.paymentElement ? (
        <CheckoutPaymentElementView element={checkout.paymentElement} />
      ) : null}
      <Button
        variant="primary"
        title="Create Checkout Session"
        onPress={() => {
          setResult(null);
          shippingApplied.current = false;
          checkout.reload().catch(() => undefined);
        }}
      />
      <Button
        title="Confirm"
        disabled={checkout.status !== 'ready'}
        onPress={async () => {
          const confirmation = await checkout.confirm();
          if (confirmation.status === 'succeeded') {
            setResult(`succeeded:${confirmation.paymentStatus}`);
          } else if (confirmation.status === 'canceled') {
            setResult('canceled');
          } else {
            setResult(`failed:${confirmation.error.message}`);
          }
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
