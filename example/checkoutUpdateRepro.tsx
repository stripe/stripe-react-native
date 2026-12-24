//
//  checkoutUpdateRepro.tsx
//  stripe-react-native
//
//  Created by George Birch on 12/24/26.
//

import React, { useState } from 'react';
import { AppRegistry, Button, Text, View } from 'react-native';
import {
  createCheckoutElements,
  initStripe,
} from '@stripe/stripe-react-native';
import {
  createCheckoutSession,
  fetchCheckoutPublishableKey,
} from './src/screens/Checkout/backend';
import {
  buildSessionParameters,
  defaultPlaygroundSettings,
} from './src/screens/Checkout/playgroundConfig';

// Use as the example app's iOS Release entry. The callbacks only record starts;
// no cart changes or payments are submitted.
function CheckoutUpdateRepro() {
  const [busy, setBusy] = useState(false);
  const [events, setEvents] = useState<string[]>([]);
  async function run() {
    setBusy(true);
    setEvents(['Loading test session']);
    const record = (event: string) => setEvents((prior) => [...prior, event]);
    try {
      const publishableKey = await fetchCheckoutPublishableKey();
      await initStripe({ publishableKey });
      const clientSecret = await createCheckoutSession(
        buildSessionParameters({
          ...defaultPlaygroundSettings,
          automaticTax: false,
          collectShippingAddress: false,
          paymentMethodSave: false,
        })
      );
      const checkout = await createCheckoutElements({
        clientSecret,
        returnURL: 'com.stripe.react.native://safepay',
        paymentElement: {},
      });
      let finish: (() => void) | undefined;
      const gate = new Promise<void>((resolve) => {
        finish = resolve;
      });
      try {
        // Ordinary back-to-back updates should run their callbacks serially.
        let controlsActive = 0;
        const control = async () => {
          controlsActive += 1;
          record(`Active control callbacks: ${controlsActive}`);
          await new Promise<void>((resolve) => setTimeout(resolve, 250));
          controlsActive -= 1;
        };
        const one = checkout.runServerUpdate(control);
        const two = checkout.runServerUpdate(control);
        await Promise.all([one, two]);
        record(`Controls finished: ${checkout.status}`);
        let inFlight = false;
        const start = Date.now();
        const update = checkout.runServerUpdate(async () => {
          record(`First callback started at ${Date.now() - start} ms`);
          inFlight = true;
          await gate;
          inFlight = false;
        });
        // Delay only the simulator's JS thread past the native 20-second deadline.
        // Neither the callback nor its promise rejection can run during this interval.
        while (Date.now() - start < 22000) {
          // Hold the event queue until the native deadline passes.
        }
        try {
          await update;
          record('First resolved');
        } catch (error) {
          const message = error instanceof Error ? error.message : 'Rejected';
          record(`${Date.now() - start} ms: ${message}`);
        }
        record(`Before retry: ${checkout.status}`);
        if (checkout.status === 'ready') {
          await checkout.runServerUpdate(async () => {
            record(inFlight ? 'Retry overlapped first' : 'Retry ran alone');
          });
        }
      } finally {
        finish?.();
        await checkout.destroy();
      }
      record('Done');
    } catch (error) {
      record(error instanceof Error ? error.name : 'Unexpected error');
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={{ marginTop: 90, padding: 20 }}>
      <Button title="Run delayed update" disabled={busy} onPress={run} />
      <Text>{events.join('\n')}</Text>
    </View>
  );
}

AppRegistry.registerComponent('example', () => CheckoutUpdateRepro);
