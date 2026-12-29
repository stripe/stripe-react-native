//
//  checkoutSubtotalRepro.tsx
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
import { usTestAddress } from './src/screens/Checkout/playgroundConfig';

// Use this file as the iOS example entry. Compare the two subtotal fields
// for the same $12 taxable item and address, changing only tax behavior.
function CheckoutSubtotalRepro() {
  const [lines, setLines] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  async function compare() {
    setBusy(true);
    setLines([]);
    const log = (line: string) => setLines((previous) => [...previous, line]);
    try {
      const publishableKey = await fetchCheckoutPublishableKey();
      await initStripe({ publishableKey });
      for (const behavior of ['exclusive', 'inclusive']) {
        log(behavior);
        const clientSecret = await createCheckoutSession({
          ui_mode: 'mobile_elements',
          currency: 'usd',
          allowed_payment_method_types: ['card'],
          automatic_tax: { enabled: true },
          invoice_creation: { enabled: true },
          shipping_address_collection: { allowed_countries: ['US'] },
          items: [
            {
              type: 'one_time_price',
              one_time_price: {
                items: [
                  {
                    price_data: {
                      currency: 'usd',
                      unit_amount: 1200,
                      tax_behavior: behavior,
                      product_data: {
                        name: 'Shirt',
                        tax_code: 'txcd_99999999',
                      },
                    },
                    quantity: 1,
                  },
                ],
              },
            },
          ],
        });
        const checkout = await createCheckoutElements({
          clientSecret,
          returnURL: 'com.stripe.react.native://safepay',
          paymentElement: { link: { display: 'never' } },
          shippingAddressElement: {},
        });
        try {
          const { name, line1, city, state, postalCode, country } =
            usTestAddress;
          await checkout.updateShippingAddress({
            name,
            address: { line1, city, state, postalCode, country },
          });
          const { totals, orderSummaryItems, tax } = checkout.session;
          const item = orderSummaryItems[0].items[0].amountDetails;
          log(`Tax: ${tax?.status}`);
          for (const [label, values] of [
            ['Cart', totals],
            ['Item', item],
          ] as const) {
            const subtotal = values.subtotal.minorUnitsAmount;
            const total = values.total.minorUnitsAmount;
            const included = values.taxInclusive.minorUnitsAmount;
            const added = values.taxExclusive.minorUnitsAmount;
            log(`${label}: subtotal ${subtotal}, total ${total}`);
            log(`Included ${included}, added ${added}`);
            // The RN docs call subtotal the amount before discounts and tax.
            if (included > 0 && subtotal + included + added !== total) {
              log(`${label} subtotal already includes tax`);
            }
          }
        } finally {
          await checkout.destroy();
        }
      }
      log('Comparison complete');
    } catch (error) {
      log(error instanceof Error ? error.name : 'Request failed');
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={{ marginTop: 90, padding: 20 }}>
      <Button title="Compare subtotals" disabled={busy} onPress={compare} />
      <Text>{lines.join('\n')}</Text>
    </View>
  );
}

AppRegistry.registerComponent('example', () => CheckoutSubtotalRepro);
