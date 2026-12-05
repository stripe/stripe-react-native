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
  requireNativeComponent,
} from 'react-native';
// @ts-expect-error TextInputState has no type definition
import TextInputState from 'react-native/Libraries/Components/TextInput/TextInputState';
import { dispatchCardViewCommand } from './cardViewCommand';
import type { CardFieldInput } from './types/cardEntry';

const NativeCardField =
  requireNativeComponent<Record<string, unknown>>('CardField');

const FULL_CARD_WARNING =
  "[@stripe/react-native-payments] You've enabled `dangerouslyGetFullCardDetails`, so full card details are returned. Do this only when you meet the PCI requirements. Do not log or store full card details. https://stripe.com/docs/security/guide#validating-pci-compliance";

export type CardFieldProps = CardFieldInput.Props & AccessibilityProps;

export const CardField = forwardRef<CardFieldInput.Methods, CardFieldProps>(
  function CardField(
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
      (
        event: NativeSyntheticEvent<{
          focusedField: CardFieldInput.FieldName | '';
        }>
      ) => {
        const { focusedField } = event.nativeEvent;
        const node = inputRef.current;
        if (focusedField) {
          TextInputState.focusInput(node);
          onFocus?.(focusedField);
          return;
        }
        TextInputState.blurInput(node);
        onBlur?.();
      },
      [onFocus, onBlur]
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
