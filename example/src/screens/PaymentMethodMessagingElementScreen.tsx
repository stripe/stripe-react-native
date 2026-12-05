import {
  PaymentMethodMessagingElement,
  PaymentMethodMessagingElementStyle,
  usePaymentMethodMessaging,
} from '@stripe/react-native-payments';
import React, { useEffect, useRef, useState } from 'react';
import { Text, View, StyleSheet, Platform } from 'react-native';
import { Picker } from '@react-native-picker/picker';
import Button from '../components/Button';
import PaymentScreen from '../components/PaymentScreen';

export default function PaymentMethodMessagingElementScreen() {
  const [price, setPrice] = useState(1000);
  const [locale, setLocale] = useState<'en' | 'fr' | 'ko'>('en');
  const [paymentMethodTypes, setPaymentMethodTypes] = useState<string[]>([
    'klarna',
  ]);
  const [textColor, setTextColor] = useState<
    'blue' | 'red' | 'yellow' | 'black'
  >('black');
  const [linkTextColor, setLinkTextColor] = useState<
    'blue' | 'red' | 'yellow' | 'black'
  >('blue');
  const [style, setStyle] = useState<PaymentMethodMessagingElementStyle>(
    PaymentMethodMessagingElementStyle.Automatic
  );
  const [fontSize, setFontSize] = useState<number>(16);

  const colorMap = {
    blue: '#0000FF',
    red: '#FF0000',
    yellow: '#FFFF00',
    black: '#000000',
  };

  const togglePaymentMethod = (method: string) => {
    setPaymentMethodTypes((prev) =>
      prev.includes(method)
        ? prev.filter((item) => item !== method)
        : [...prev, method]
    );
  };

  return (
    <PaymentScreen>
      <MessagingPreview
        price={price}
        locale={locale}
        paymentMethodTypes={paymentMethodTypes}
        appearance={{
          style,
          textColor: colorMap[textColor],
          linkTextColor: colorMap[linkTextColor],
          font: { size: fontSize },
        }}
      />
      <Button
        variant="primary"
        onPress={() => togglePaymentMethod('klarna')}
        title={`Klarna ${paymentMethodTypes.includes('klarna') ? '✓' : ''}`}
      />
      <Button
        variant="primary"
        onPress={() => togglePaymentMethod('affirm')}
        title={`Affirm ${paymentMethodTypes.includes('affirm') ? '✓' : ''}`}
      />
      <Button
        variant="primary"
        onPress={() => togglePaymentMethod('afterpay_clearpay')}
        title={`Afterpay/Clearpay ${paymentMethodTypes.includes('afterpay_clearpay') ? '✓' : ''}`}
      />
      <Button
        variant="primary"
        onPress={() => {
          setPrice((prev) => prev + 1000);
        }}
        title={`Price ${price} click to increase`}
      />
      <Button
        variant="primary"
        onPress={() => {
          setPrice(0);
        }}
        title="Set price to 0"
      />
      <View style={styles.pickerContainer}>
        <Text style={styles.pickerLabel}>Locale:</Text>
        <Picker
          selectedValue={locale}
          onValueChange={(itemValue) => setLocale(itemValue)}
          style={styles.picker}
        >
          <Picker.Item label="English (en)" value="en" />
          <Picker.Item label="French (fr)" value="fr" />
          <Picker.Item label="Korean (ko)" value="ko" />
        </Picker>
      </View>
      <View style={styles.pickerContainer}>
        <Text style={styles.pickerLabel}>Text Color:</Text>
        <Picker
          selectedValue={textColor}
          onValueChange={(itemValue) => setTextColor(itemValue)}
          style={styles.picker}
        >
          <Picker.Item label="Black" value="black" />
          <Picker.Item label="Blue" value="blue" />
          <Picker.Item label="Red" value="red" />
          <Picker.Item label="Yellow" value="yellow" />
        </Picker>
      </View>
      <View style={styles.pickerContainer}>
        <Text style={styles.pickerLabel}>Link Text Color:</Text>
        <Picker
          selectedValue={linkTextColor}
          onValueChange={(itemValue) => setLinkTextColor(itemValue)}
          style={styles.picker}
        >
          <Picker.Item label="Black" value="black" />
          <Picker.Item label="Blue" value="blue" />
          <Picker.Item label="Red" value="red" />
          <Picker.Item label="Yellow" value="yellow" />
        </Picker>
      </View>
      <View style={styles.pickerContainer}>
        <Text style={styles.pickerLabel}>Font Size:</Text>
        <Picker
          selectedValue={fontSize}
          onValueChange={(itemValue) => setFontSize(itemValue)}
          style={styles.picker}
        >
          <Picker.Item label="12" value={12} />
          <Picker.Item label="16" value={16} />
          <Picker.Item label="24" value={24} />
        </Picker>
      </View>
      <View style={styles.pickerContainer}>
        <Text style={styles.pickerLabel}>Style:</Text>
        <Picker
          selectedValue={style}
          onValueChange={(itemValue) => setStyle(itemValue)}
          style={styles.picker}
        >
          <Picker.Item
            label="Automatic"
            value={PaymentMethodMessagingElementStyle.Automatic}
          />
          <Picker.Item
            label="Light"
            value={PaymentMethodMessagingElementStyle.Light}
          />
          <Picker.Item
            label="Dark"
            value={PaymentMethodMessagingElementStyle.Dark}
          />
          <Picker.Item
            label="Flat"
            value={PaymentMethodMessagingElementStyle.Flat}
          />
        </Picker>
      </View>
    </PaymentScreen>
  );
}

function MessagingPreview({
  price,
  locale,
  paymentMethodTypes,
  appearance,
}: {
  price: number;
  locale: 'en' | 'fr' | 'ko';
  paymentMethodTypes: string[];
  appearance: {
    style: PaymentMethodMessagingElementStyle;
    textColor: string;
    linkTextColor: string;
    font: { size: number };
  };
}) {
  const messaging = usePaymentMethodMessaging({
    getConfiguration: async () => ({
      amount: price,
      currency: 'usd',
      locale,
      country: 'US',
      paymentMethodTypes,
    }),
  });
  const skipReload = useRef(true);

  useEffect(() => {
    if (skipReload.current) {
      skipReload.current = false;
      return;
    }
    void messaging.reload();
    // reload reads the latest getConfiguration. `messaging` is a new object each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [price, locale, paymentMethodTypes, messaging.reload]);

  return (
    <>
      {messaging.status === 'no_content' ||
      messaging.status === 'idle' ? null : (
        <PaymentMethodMessagingElement
          element={messaging}
          appearance={appearance}
        />
      )}
      <Text style={styles.pickerLabel}>State: {messaging.status}</Text>
      {messaging.status === 'error' ? (
        <Text>{messaging.error?.message}</Text>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  pickerContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '90%',
  },
  pickerLabel: {
    fontSize: 16,
    fontWeight: '600',
  },
  picker: {
    flex: 1,
    height: Platform.OS === 'ios' ? 200 : 60,
  },
});
