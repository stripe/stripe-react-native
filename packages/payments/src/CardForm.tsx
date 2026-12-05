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
  Platform,
  requireNativeComponent,
} from 'react-native';
// @ts-expect-error TextInputState has no type definition
import TextInputState from 'react-native/Libraries/Components/TextInput/TextInputState';
import { dispatchCardViewCommand } from './cardViewCommand';
import type { CardFormView } from './types/cardEntry';

const NativeCardForm =
  requireNativeComponent<Record<string, unknown>>('CardForm');

const FULL_CARD_WARNING =
  "[@stripe/react-native-payments] You've enabled `dangerouslyGetFullCardDetails`, so full card details are returned. Do this only when you meet the PCI requirements. Do not log or store full card details. https://stripe.com/docs/security/guide#validating-pci-compliance";

export type CardFormProps = CardFormView.Props & AccessibilityProps;

export const CardForm = forwardRef<CardFormView.Methods, CardFormProps>(
  function CardForm(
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
  ) {
    const inputRef = useRef<React.ElementRef<typeof NativeCardForm> | null>(
      null
    );
    const androidForm = Platform.OS === 'android';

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

        if (
          Object.prototype.hasOwnProperty.call(card, 'number') ||
          Object.prototype.hasOwnProperty.call(card, 'cvc')
        ) {
          data.number = card.number || '';
          data.cvc = card.cvc || '';
          if (__DEV__ && onFormComplete && card.complete) {
            console.warn(FULL_CARD_WARNING);
          }
        }
        onFormComplete?.(data);
      },
      [onFormComplete]
    );

    const onFocusHandler = useCallback(
      (event: NativeSyntheticEvent<{ focusedField: string }>) => {
        const node = inputRef.current;
        if (event.nativeEvent.focusedField) {
          TextInputState.focusInput(node);
          return;
        }
        TextInputState.blurInput(node);
      },
      []
    );

    useImperativeHandle(ref, () => ({
      focus() {
        dispatchCardViewCommand(inputRef.current, 'focus');
      },
      blur() {
        dispatchCardViewCommand(inputRef.current, 'blur');
        TextInputState.blurInput(inputRef.current);
      },
      clear() {
        dispatchCardViewCommand(inputRef.current, 'clear');
      },
    }));

    useLayoutEffect(() => {
      const node = inputRef.current!;
      TextInputState.registerInput(node);
      return () => {
        TextInputState.unregisterInput(node);
        if (TextInputState.currentlyFocusedInput() === node) {
          dispatchCardViewCommand(node, 'blur');
          TextInputState.blurInput(node);
        }
      };
    }, []);

    return (
      <NativeCardForm
        {...props}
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
          number: androidForm ? androidPlaceholders?.number : undefined,
          expiration: androidForm ? androidPlaceholders?.expiration : undefined,
          cvc: androidForm ? androidPlaceholders?.cvc : undefined,
          postalCode: androidForm ? androidPlaceholders?.postalCode : undefined,
        }}
        defaultValues={{
          countryCode: androidForm
            ? androidDefaultValues?.countryCode
            : undefined,
        }}
        onFocusChange={onFocusHandler}
        autofocus={autofocus ?? false}
        dangerouslyGetFullCardDetails={dangerouslyGetFullCardDetails ?? false}
        disabled={disabled ?? false}
        postalCodeEnabled
      />
    );
  }
);
