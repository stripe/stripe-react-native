import React, { useCallback, useState } from 'react';
import {
  AddToWalletButton,
  Constants,
  canAddCardToWallet,
  createPlatformPayPaymentMethod,
  createPlatformPayToken,
  confirmPlatformPayPayment,
  GooglePayCardToken,
  isPlatformPaySupported,
  PlatformPay,
  PlatformPayButton,
} from '@stripe/stripe-react-native';
import PaymentScreen from '../components/PaymentScreen';
import { API_URL } from '../Config';
import { createPaymentIntent } from '../api/backend';
import { Alert, StyleSheet, View, Image } from 'react-native';
// @ts-ignore
import AddToGooglePayPNG from '../assets/Add-to-Google-Pay-Button-dark-no-shadow.png';

const LIVE_CARD_ID = 'ic_1KnTM2F05jLespP6wNLZQ1mu';
const addToGooglePaySource = Image.resolveAssetSource(AddToGooglePayPNG);

export default function GooglePayScreen() {
  const [isGooglePaySupported, setIsGooglePaySupported] = useState(false);
  const [ephemeralKey, setEphemeralKey] = useState({});
  const [showAddToWalletButton, setShowAddToWalletButton] = useState(true);
  const [cardDetails, setCardDetails] = useState<any>(null);
  const [androidCardToken, setAndroidCardToken] =
    useState<null | GooglePayCardToken>(null);
  const [clientSecret, setClientSecret] = useState<String | null>(null);

  const onInit = useCallback(() => {
    fetchEphemeralKey();
    checkIfCardInWallet();
    checkIfGooglePayIsSupported();
    fetchPaymentIntentClientSecret();
  }, []);

  const checkIfGooglePayIsSupported = async () => {
    setIsGooglePaySupported(await isPlatformPaySupported());
  };

  // The demo backend has no merchant with Stripe Issuing, so the two Issuing
  // requests below fail and the Add to Wallet button stays hidden. To try push
  // provisioning, point them at your own server (see the Issuing docs).
  const checkIfCardInWallet = async () => {
    const response = await fetch(`${API_URL}/issuing-card-details`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        id: LIVE_CARD_ID,
      }),
    });

    const card = await response.json();
    if (!card?.last4) {
      // No card to offer: the backend answered with an error.
      setShowAddToWalletButton(false);
      return;
    }
    setCardDetails(card);

    const { canAddCard, details, error } = await canAddCardToWallet({
      primaryAccountIdentifier: card?.wallet?.primary_account_identifier,
      cardLastFour: card.last4,
      cardBrand: card.brand,
    });

    if (error) {
      Alert.alert(error.code, error.message);
    } else {
      setShowAddToWalletButton(canAddCard ?? false);
      if (details?.status) {
        console.log(`Card status for native wallet: ${details.status}`);
      }
      if (
        details?.token?.status === 'TOKEN_STATE_NEEDS_IDENTITY_VERIFICATION'
      ) {
        setAndroidCardToken(details.token);
      }
    }
  };

  const fetchPaymentIntentClientSecret = async () => {
    const result = await createPaymentIntent({
      currency: 'usd',
      items: ['id-1'],
    });
    if (!result.clientSecret) {
      Alert.alert('Error fetching client secret.', result.error);
    }
    setClientSecret(result.clientSecret);
  };

  const pay = async () => {
    const { error, paymentIntent } = await confirmPlatformPayPayment(
      clientSecret as string,
      {
        googlePay: {
          testEnv: true,
          merchantName: 'Test',
          merchantCountryCode: 'US',
          currencyCode: 'usd',
          billingAddressConfig: {
            format: PlatformPay.BillingAddressFormat.Full,
            isPhoneNumberRequired: true,
            isRequired: true,
          },
        },
      }
    );

    if (error) {
      Alert.alert('Failure', error.localizedMessage);
    } else {
      Alert.alert('Success', 'Check the logs for payment intent details.');
      console.log(JSON.stringify(paymentIntent, null, 2));
      setClientSecret(null);
    }
  };

  /*
    As an alternative you can only create a paymentMethod instead of confirming the payment.
  */
  const createPaymentMethod = async () => {
    const { error, paymentMethod, shippingContact } =
      await createPlatformPayPaymentMethod({
        googlePay: {
          amount: 12,
          currencyCode: 'USD',
          testEnv: true,
          merchantName: 'Test',
          merchantCountryCode: 'US',
          billingAddressConfig: {
            format: PlatformPay.BillingAddressFormat.Full,
            isPhoneNumberRequired: true,
            isRequired: true,
          },
          shippingAddressConfig: {
            isRequired: true,
          },
          isEmailRequired: true,
        },
      });

    if (error) {
      Alert.alert('Failure', error.localizedMessage);
    } else {
      Alert.alert('Success', 'Check the logs for payment method details.');
      console.log(JSON.stringify(paymentMethod, null, 2));
      console.log(JSON.stringify(shippingContact, null, 2));
    }
  };

  const createToken = async () => {
    const { error, token, shippingContact } = await createPlatformPayToken({
      googlePay: {
        amount: 12,
        currencyCode: 'USD',
        testEnv: true,
        merchantName: 'Test',
        merchantCountryCode: 'US',
        billingAddressConfig: {
          format: PlatformPay.BillingAddressFormat.Full,
          isPhoneNumberRequired: true,
          isRequired: true,
        },
        shippingAddressConfig: {
          isRequired: true,
        },
        isEmailRequired: true,
      },
    });

    if (error) {
      Alert.alert('Failure', error.localizedMessage);
    } else {
      Alert.alert('Success', 'Check the logs for token details.');
      console.log(JSON.stringify(token, null, 2));
      console.log(JSON.stringify(shippingContact, null, 2));
    }
  };

  const fetchEphemeralKey = async () => {
    const response = await fetch(`${API_URL}/ephemeral-key`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        apiVersion: Constants.API_VERSIONS.ISSUING,
        issuingCardId: LIVE_CARD_ID,
      }),
    });
    const key = await response.json();
    setEphemeralKey(key);
  };

  return (
    <PaymentScreen onInit={onInit}>
      <View style={styles.row}>
        <PlatformPayButton
          disabled={!isGooglePaySupported || !clientSecret}
          style={styles.donateButton}
          type={PlatformPay.ButtonType.Donate}
          borderRadius={0}
          onPress={pay}
          testID="donate-with-g-pay"
        />
      </View>

      <View style={styles.row}>
        <PlatformPayButton
          disabled={!isGooglePaySupported}
          style={styles.standardButton}
          type={PlatformPay.ButtonType.GooglePayMark}
          appearance={PlatformPay.ButtonStyle.White}
          borderRadius={25}
          onPress={createPaymentMethod}
          testID="pay-with-g-pay"
        />

        <PlatformPayButton
          disabled={!isGooglePaySupported}
          style={styles.buyButton}
          onPress={createToken}
          testID="buy-with-g-pay"
        />
      </View>
      {showAddToWalletButton &&
        isGooglePaySupported &&
        addToGooglePaySource && (
          <View style={styles.row}>
            <AddToWalletButton
              androidAssetSource={addToGooglePaySource}
              style={styles.addToWalletButton}
              cardDetails={{
                name: cardDetails?.cardholder?.name,
                primaryAccountIdentifier:
                  cardDetails?.wallet?.primary_account_identifier,
                lastFour: cardDetails?.last4,
                description: 'Added by Stripe',
              }}
              token={androidCardToken}
              ephemeralKey={ephemeralKey}
              onComplete={({ error }) => {
                Alert.alert(
                  error ? error.code : 'Success',
                  error
                    ? error.message
                    : 'Card was successfully added to the wallet.'
                );
              }}
              testID="add-to-g-pay"
            />
          </View>
        )}
    </PaymentScreen>
  );
}

const styles = StyleSheet.create({
  row: {
    marginTop: 30,
    flexDirection: 'row',
    width: '100%',
    justifyContent: 'space-around',
  },
  donateButton: {
    width: 222,
    height: 48,
  },
  standardButton: {
    width: 112,
    height: 48,
  },
  buyButton: {
    width: 202,
    height: 48,
  },
  addToWalletButton: {
    width: 190,
    height: 60,
  },
});
