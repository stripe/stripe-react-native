import {
  createStripeClient,
  installStripeClient,
  StripeClientProvider,
  type StripeClient,
} from '@stripe/react-native-core';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet } from 'react-native';
import { colors } from '../colors';
import { fetchPublishableKey } from '../helpers';

interface Props {
  paymentMethod?: string;
  onInit?(): void;
  children?: React.ReactNode;
}

const PaymentScreen: React.FC<Props> = ({
  paymentMethod,
  children,
  onInit,
}) => {
  const [loading, setLoading] = useState(true);
  const [client, setClient] = useState<StripeClient | null>(null);

  useEffect(() => {
    async function initialize() {
      const publishableKey = await fetchPublishableKey(paymentMethod);
      if (publishableKey) {
        const nextClient = createStripeClient({
          publishableKey,
          iosMerchantIdentifier: 'merchant.com.stripe.react.native',
          iosUrlScheme: 'com.stripe.react.native',
          // Routes urlScheme://safepay back to PaymentLauncher. Pay by bank
          // must not set this.
          setReturnUrlSchemeOnAndroid: paymentMethod !== 'pay_by_bank',
        });
        // Native views such as PaymentMethodMessagingElement configure as soon
        // as they mount. Install the client first so PaymentConfiguration
        // exists before that configure call.
        await installStripeClient(nextClient);
        setClient(nextClient);
        setLoading(false);
        onInit?.();
      }
    }
    initialize();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (loading || !client) {
    return <ActivityIndicator size="large" style={StyleSheet.absoluteFill} />;
  }

  return (
    <StripeClientProvider client={client}>
      <ScrollView
        accessibilityLabel="payment-screen"
        style={styles.container}
        keyboardShouldPersistTaps="always"
      >
        {children}
      </ScrollView>
    </StripeClientProvider>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.white,
    paddingTop: 20,
    paddingHorizontal: 16,
  },
});

export default PaymentScreen;
