//
//  checkoutNavigationRepro.tsx
//  stripe-react-native
//
//  Created by George Birch on 12/24/26.
//

import React, { useState } from 'react';
import { AppRegistry, Button, Text, View } from 'react-native';
import {
  CheckoutPaymentElementView,
  initStripe,
  useCheckoutElements,
} from '@stripe/stripe-react-native';
import {
  createCheckoutSession,
  fetchCheckoutPublishableKey,
} from './src/screens/Checkout/backend';
import {
  buildSessionParameters,
  checkoutConfiguration,
  defaultPlaygroundSettings,
} from './src/screens/Checkout/playgroundConfig';

// Bundle this entry instead of index.js to exercise an inline element moving
// between two steps without changing the session or creating a second element.
async function getConfiguration() {
  const settings = {
    ...defaultPlaygroundSettings,
    automaticTax: false,
    collectShippingAddress: false,
    paymentMethodSave: false,
    linkMode: 'never' as const,
    paymentElementApplePayEnabled: false,
  };
  const publishableKey = await fetchCheckoutPublishableKey();
  await initStripe({ publishableKey });
  const clientSecret = await createCheckoutSession(
    buildSessionParameters(settings)
  );
  return checkoutConfiguration({ clientSecret, settings });
}

function CheckoutNavigationRepro() {
  const checkout = useCheckoutElements({ getConfiguration });
  const [step, setStep] = useState<'A' | 'B' | null>('B');
  const [height, setHeight] = useState(0);
  if (!checkout.paymentElement) {
    return <Text style={{ marginTop: 96 }}>Checkout: {checkout.status}</Text>;
  }
  const payment = (
    <View onLayout={(event) => setHeight(event.nativeEvent.layout.height)}>
      <CheckoutPaymentElementView element={checkout.paymentElement} />
    </View>
  );
  return (
    <View style={{ padding: 24, marginTop: 76 }}>
      <Text>
        Step {step ?? 'none'} · {checkout.status} · {height} pt
      </Text>
      <Button title="Move to A" onPress={() => setStep('A')} />
      <Button title="Move to B" onPress={() => setStep('B')} />
      <Button title="Unmount" onPress={() => setStep(null)} />
      {/* Keep both sections mounted. Only one contains the element per render. */}
      <View collapsable={false} style={{ marginTop: 20 }}>
        <Text>Section A</Text>
        {step === 'A' && payment}
      </View>
      <View collapsable={false} style={{ marginTop: 20 }}>
        <Text>Section B</Text>
        {step === 'B' && payment}
      </View>
    </View>
  );
}

AppRegistry.registerComponent('example', () => CheckoutNavigationRepro);
