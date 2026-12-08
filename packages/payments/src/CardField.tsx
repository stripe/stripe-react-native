import React, {
  forwardRef,
  useCallback,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
} from 'react';
import { AccessibilityProps, NativeSyntheticEvent } from 'react-native';
// @ts-expect-error TextInputState has no type definition
import TextInputState from 'react-native/Libraries/Components/TextInput/TextInputState';
import NativeCardField, { Commands } from './native/NativeCardField';
import type { CardFieldInput } from './types/cardEntry';

const FULL_CARD_WARNING =
  "[@stripe/react-native-payments] You've enabled `dangerouslyGetFullCardDetails`, so full card details are returned. Do this only when you meet the PCI requirements. Do not log or store full card details. https://stripe.com/docs/security/guide#validating-pci-compliance";

export type CardFieldProps = CardFieldInput.Props & AccessibilityProps;

export const CardField = forwardRef<CardFieldInput.Methods, CardFieldProps>(
  function CardFieldComponent(
    {
      onCardChange,
      onFocus,
      onBlur,
      cardStyle,
      placeholders,
      autofocus,
      postalCodeEnabled,
      disabled,
      dangerouslyGetFullCardDetails,
      ...props
    },
    ref
  ) {
    const inputRef = useRef<React.ElementRef<typeof NativeCardField> | null>(
      null
    );

    const onCardChangeHandler = useCallback(
      (event: NativeSyntheticEvent<{ card: CardFieldInput.Details }>) => {
        const card = event.nativeEvent.card;
        const data: CardFieldInput.Details = {
          last4: card.last4,
          expiryMonth: card.expiryMonth,
          expiryYear: card.expiryYear,
          complete: card.complete,
          brand: card.brand,
          validExpiryDate: card.validExpiryDate,
          validNumber: card.validNumber,
          validCVC: card.validCVC,
        };

        if (Object.prototype.hasOwnProperty.call(card, 'postalCode')) {
          data.postalCode = card.postalCode || '';
        }
        if (
          Object.prototype.hasOwnProperty.call(card, 'number') ||
          Object.prototype.hasOwnProperty.call(card, 'cvc')
        ) {
          data.number = card.number || '';
          data.cvc = card.cvc || '';
          if (__DEV__ && onCardChange && card.complete) {
            console.warn(FULL_CARD_WARNING);
          }
        }
        onCardChange?.(data);
      },
      [onCardChange]
    );

    const onFocusHandler = useCallback(
      (event: NativeSyntheticEvent<{ focusedField: string }>) => {
        const { focusedField } = event.nativeEvent;
        const node = inputRef.current;
        if (focusedField) {
          TextInputState.focusInput(node);
          onFocus?.(focusedField as CardFieldInput.FieldName);
          return;
        }
        TextInputState.blurInput(node);
        onBlur?.();
      },
      [onFocus, onBlur]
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
        if (node != null) {
          Commands.blur(node);
        }
        TextInputState.blurInput(inputRef.current);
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
      const node = inputRef.current!;
      TextInputState.registerInput(node);
      return () => {
        TextInputState.unregisterInput(node);
        if (TextInputState.currentlyFocusedInput() === node) {
          Commands.blur(node);
          TextInputState.blurInput(node);
        }
      };
    }, []);

    return (
      <NativeCardField
        ref={inputRef}
        onCardChange={onCardChangeHandler}
        onFocusChange={onFocusHandler}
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
          number: placeholders?.number,
          expiration: placeholders?.expiration,
          cvc: placeholders?.cvc,
          postalCode: placeholders?.postalCode,
        }}
        autofocus={autofocus ?? false}
        postalCodeEnabled={postalCodeEnabled ?? true}
        disabled={disabled ?? false}
        dangerouslyGetFullCardDetails={dangerouslyGetFullCardDetails ?? false}
        {...props}
      />
    );
  }
);
