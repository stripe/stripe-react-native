import React, {
  forwardRef,
  useCallback,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
} from 'react';
import {
  AccessibilityProps,
  NativeSyntheticEvent,
  StyleProp,
  ViewStyle,
} from 'react-native';
import {
  blurInput,
  currentlyFocusedInput,
  focusInput,
  registerInput,
  unregisterInput,
} from './helpers';
import NativeCardForm, {
  Commands,
  type FocusChangeEvent,
} from './specs/NativeCardForm';
import type { CardBrand } from './types/cardBrand';
import type * as CardFormView from './types/cardFormView';

/**
 *  Card Form Component Props
 */
export interface CardFormProps extends AccessibilityProps {
  style?: StyleProp<ViewStyle>;
  autofocus?: boolean;
  testID?: string;
  /** Applies a disabled state such that user input is not accepted. Defaults to false. */
  disabled?: boolean;
  /** All styles except backgroundColor, cursorColor, borderColor, and borderRadius are Android only */
  cardStyle?: CardFormView.Styles;
  /** The list of preferred networks that should be used to process payments made with a co-branded card.
   * This value will only be used if your user hasn't selected a network themselves. */
  preferredNetworks?: Array<CardBrand>;
  /** Android only. Ignored on iOS. */
  androidPlaceholders?: CardFormView.Placeholders;
  /** Android only. Ignored on iOS. */
  androidDefaultValues?: CardFormView.DefaultValues;
  onFormComplete?(card: CardFormView.Details): void;
  /**
   * WARNING: If set to `true` the full card number will be returned in the `onFormComplete` handler.
   * Only do this if you're certain that you fulfill the necessary PCI compliance requirements.
   * Make sure that you're not mistakenly logging or storing full card details!
   * See the docs for details: https://stripe.com/docs/security/guide#validating-pci-compliance
   */
  dangerouslyGetFullCardDetails?: boolean;
}

/**
 *  Card Form Component
 *
 * Card details stay in the native view unless `dangerouslyGetFullCardDetails`
 * is set. `onFormComplete` reports `last4`, brand, expiry, and whether the form
 * is complete. After `complete` is true, call `createPaymentMethod` or
 * `confirmPayment` with `paymentMethodType: 'Card'` and billing details. Native
 * reads the completed CardForm; do not pass the card number.
 *
 * `CardForm` takes no `client` prop. Native looks up the card number and checks
 * whether to offer a choice of card network. Both use the installed client, so
 * pay with that same client. Install it before you mount this component: on
 * Android the app crashes if no client was ever installed.
 *
 * `androidPlaceholders` and `androidDefaultValues` apply on Android and are
 * ignored on iOS. The ref methods are `focus`, `blur`, and `clear`.
 *
 * @example
 * ```ts
 * const cardForm = useRef<CardFormView.Methods>(null);
 *
 * <CardForm
 *    ref={cardForm}
 *    androidPlaceholders={{ number: 'Card number' }}
 *    onFormComplete={(cardDetails) => {
 *      setCard(cardDetails);
 *    }}
 *    style={{height: 200}}
 *  />
 * ```
 * @param __namedParameters CardFormProps
 * @returns JSX.Element
 * @category ReactComponents
 */
export const CardForm = forwardRef<CardFormView.Methods, CardFormProps>(
  (
    {
      onFormComplete,
      cardStyle,
      androidPlaceholders,
      androidDefaultValues,
      autofocus,
      dangerouslyGetFullCardDetails,
      disabled,
      ...props
    },
    ref
  ) => {
    const inputRef = useRef<React.ElementRef<typeof NativeCardForm> | null>(
      null
    );

    const onFormCompleteHandler = useCallback(
      (event: NativeSyntheticEvent<{ card: CardFormView.Details }>) => {
        const card = event.nativeEvent.card;

        const data: CardFormView.Details = {
          last4: card.last4,
          expiryMonth: card.expiryMonth,
          expiryYear: card.expiryYear,
          complete: card.complete,
          brand: card.brand,
          country: card.country,
          postalCode: card.postalCode,
        };

        if (card.hasOwnProperty('number') || card.hasOwnProperty('cvc')) {
          data.number = card.number || '';
          data.cvc = card.cvc || '';
          if (__DEV__ && onFormComplete && card.complete) {
            console.warn(
              `[stripe-react-native] ⚠️ WARNING: You've enabled \`dangerouslyGetFullCardDetails\`, meaning full card details are being returned. Only do this if you're certain that you fulfill the necessary PCI compliance requirements. Make sure that you're not mistakenly logging or storing full card details! See the docs for details: https://stripe.com/docs/security/guide#validating-pci-compliance`
            );
          }
        }
        onFormComplete?.(data);
      },
      [onFormComplete]
    );

    const onFocusHandler = useCallback(
      (event: NativeSyntheticEvent<FocusChangeEvent>) => {
        const { focusedField } = event.nativeEvent;
        const node = inputRef.current;
        if (focusedField) {
          focusInput(node);
        } else {
          blurInput(node);
        }
      },
      []
    );

    useImperativeHandle(ref, () => ({
      focus() {
        const node = inputRef.current;
        if (node == null) {
          return;
        }
        Commands.focus(node);
      },
      blur() {
        const node = inputRef.current;
        if (node == null) {
          return;
        }
        Commands.blur(node);
      },
      clear() {
        const node = inputRef.current;
        if (node == null) {
          return;
        }
        Commands.clear(node);
      },
    }));

    useLayoutEffect(() => {
      const inputRefValue = inputRef.current;
      if (inputRefValue !== null) {
        registerInput(inputRefValue);
        return () => {
          unregisterInput(inputRefValue);
          if (currentlyFocusedInput() === inputRefValue) {
            Commands.blur(inputRefValue);
            blurInput(inputRefValue);
          }
        };
      }
      return () => {};
    }, []);

    return (
      <NativeCardForm
        ref={inputRef}
        onFormComplete={onFormCompleteHandler}
        cardStyle={{
          backgroundColor: cardStyle?.backgroundColor,
          borderColor: cardStyle?.borderColor,
          borderWidth: cardStyle?.borderWidth,
          borderRadius: cardStyle?.borderRadius,
          cursorColor: cardStyle?.cursorColor,
          fontSize: cardStyle?.fontSize,
          placeholderColor: cardStyle?.placeholderColor,
          textColor: cardStyle?.textColor,
          textErrorColor: cardStyle?.textErrorColor,
          fontFamily: cardStyle?.fontFamily,
        }}
        placeholders={{
          number: androidPlaceholders?.number,
          expiration: androidPlaceholders?.expiration,
          cvc: androidPlaceholders?.cvc,
          postalCode: androidPlaceholders?.postalCode,
        }}
        defaultValues={{
          countryCode: androidDefaultValues?.countryCode,
        }}
        onFocusChange={onFocusHandler}
        autofocus={autofocus ?? false}
        dangerouslyGetFullCardDetails={dangerouslyGetFullCardDetails ?? false}
        disabled={disabled ?? false}
        {...props}
        postalCodeEnabled
      />
    );
  }
);
