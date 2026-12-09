import React, { createRef } from 'react';
import * as ReactNative from 'react-native';
import { Platform } from 'react-native';
import { fireEvent, render } from '@testing-library/react-native';
// @ts-expect-error TextInputState has no type definition
import TextInputState from 'react-native/Libraries/Components/TextInput/TextInputState';
import {
  AuBECSDebitForm,
  CardBrand,
  CardField,
  CardForm,
  CardFieldInput,
} from '../src';
import type { CardFieldProps, CardFormProps, CardFormView } from '../src';
import { dispatchCardViewCommand } from '../src/cardViewCommand';

const dispatch = jest.fn();

beforeEach(() => {
  Platform.OS = 'ios';
  dispatch.mockReset();
  jest
    .spyOn(ReactNative.UIManager, 'dispatchViewManagerCommand')
    .mockImplementation(dispatch);
});

afterEach(() => {
  jest.restoreAllMocks();
  (global as { __DEV__?: boolean }).__DEV__ = true;
});

const partialCard: CardFieldInput.Details = {
  last4: '4242',
  expiryMonth: 12,
  expiryYear: 34,
  complete: false,
  brand: 'Visa',
  validExpiryDate: CardFieldInput.ValidationState.Incomplete,
  validNumber: CardFieldInput.ValidationState.Valid,
  validCVC: CardFieldInput.ValidationState.Unknown,
};

function cardNode(view: ReturnType<typeof render>) {
  return view.UNSAFE_getByType('CardField' as never);
}

function formNode(view: ReturnType<typeof render>) {
  return view.UNSAFE_getByType('CardForm' as never);
}

describe('dispatchCardViewCommand', () => {
  it('does nothing when the view has no native tag', () => {
    dispatchCardViewCommand(null, 'blur');
    expect(dispatch).not.toHaveBeenCalled();
  });
});

describe('CardField', () => {
  it('passes defaults and keeps the ref commands', () => {
    const ref = createRef<CardFieldInput.Methods>();
    const view = render(
      <CardField
        ref={ref}
        preferredNetworks={[CardBrand.Visa]}
        cardStyle={{ backgroundColor: '#fff' }}
      />
    );
    const node = cardNode(view);
    expect(node.props.autofocus).toBe(false);
    expect(node.props.postalCodeEnabled).toBe(true);
    expect(node.props.disabled).toBe(false);
    expect(node.props.dangerouslyGetFullCardDetails).toBe(false);
    expect(node.props.preferredNetworks).toEqual([CardBrand.Visa]);
    expect(node.props.cardStyle).toEqual(
      expect.objectContaining({ backgroundColor: '#fff' })
    );
    expect(CardBrand.Visa).toBe(7);

    ref.current?.focus();
    ref.current?.blur();
    ref.current?.clear();
    expect(dispatch).toHaveBeenNthCalledWith(
      1,
      expect.any(Number),
      'focus',
      []
    );
    expect(dispatch).toHaveBeenNthCalledWith(2, expect.any(Number), 'blur', []);
    expect(dispatch).toHaveBeenNthCalledWith(
      3,
      expect.any(Number),
      'clear',
      []
    );
  });

  it('applies explicit flags and placeholders', () => {
    const view = render(
      <CardField
        autofocus
        postalCodeEnabled={false}
        disabled={false}
        dangerouslyGetFullCardDetails
        placeholders={{ number: 'PAN', cvc: 'CVC' }}
      />
    );
    const node = cardNode(view);
    expect(node.props.autofocus).toBe(true);
    expect(node.props.postalCodeEnabled).toBe(false);
    expect(node.props.disabled).toBe(false);
    expect(node.props.dangerouslyGetFullCardDetails).toBe(true);
    expect(node.props.placeholders).toEqual(
      expect.objectContaining({ number: 'PAN', cvc: 'CVC' })
    );
  });

  it('maps card details, including an empty postal code and partial PAN', () => {
    const onCardChange = jest.fn();
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const view = render(<CardField onCardChange={onCardChange} />);
    fireEvent(cardNode(view), 'onCardChange', {
      nativeEvent: {
        card: {
          ...partialCard,
          postalCode: '94107',
          number: undefined,
          cvc: '123',
        },
      },
    });
    expect(onCardChange).toHaveBeenCalledWith(
      expect.objectContaining({
        last4: '4242',
        postalCode: '94107',
        number: '',
        cvc: '123',
        complete: false,
      })
    );
    fireEvent(cardNode(view), 'onCardChange', {
      nativeEvent: {
        card: { ...partialCard, postalCode: '', number: '', cvc: '' },
      },
    });
    expect(onCardChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ postalCode: '', number: '', cvc: '' })
    );
    expect(warn).not.toHaveBeenCalled();
  });

  it('warns when full card details are complete', () => {
    const onCardChange = jest.fn();
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const view = render(<CardField onCardChange={onCardChange} />);
    fireEvent(cardNode(view), 'onCardChange', {
      nativeEvent: {
        card: {
          ...partialCard,
          complete: true,
          number: '4242424242424242',
        },
      },
    });
    expect(onCardChange).toHaveBeenCalledWith(
      expect.objectContaining({
        number: '4242424242424242',
        cvc: '',
        complete: true,
      })
    );
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('dangerouslyGetFullCardDetails')
    );
  });

  it('skips the full-card warning outside development', () => {
    (global as { __DEV__?: boolean }).__DEV__ = false;
    const onCardChange = jest.fn();
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const view = render(<CardField onCardChange={onCardChange} />);
    fireEvent(cardNode(view), 'onCardChange', {
      nativeEvent: {
        card: { ...partialCard, complete: true, cvc: '123' },
      },
    });
    expect(onCardChange).toHaveBeenCalledWith(
      expect.objectContaining({ cvc: '123', number: '' })
    );
    expect(warn).not.toHaveBeenCalled();
  });

  it('reports a card without postal or full details', () => {
    const onCardChange = jest.fn();
    const view = render(<CardField onCardChange={onCardChange} />);
    fireEvent(cardNode(view), 'onCardChange', {
      nativeEvent: { card: partialCard },
    });
    expect(onCardChange).toHaveBeenCalledWith(
      expect.not.objectContaining({ postalCode: expect.anything() })
    );
    expect(onCardChange.mock.calls[0][0].number).toBeUndefined();

    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const bare = render(<CardField />);
    fireEvent(cardNode(bare), 'onCardChange', {
      nativeEvent: {
        card: { ...partialCard, complete: true, number: '4242424242424242' },
      },
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it('registers the focused field so a scroll view can dismiss the keyboard', () => {
    const onFocus = jest.fn();
    const onBlur = jest.fn();
    const view = render(<CardField onFocus={onFocus} onBlur={onBlur} />);
    const node = cardNode(view);
    fireEvent(node, 'onFocusChange', {
      nativeEvent: { focusedField: 'CardNumber' },
    });
    expect(onFocus).toHaveBeenCalledWith('CardNumber');
    const focused = TextInputState.currentlyFocusedInput();
    expect(focused).not.toBeNull();

    TextInputState.blurTextInput(focused);
    expect(TextInputState.currentlyFocusedInput()).toBeNull();

    fireEvent(node, 'onFocusChange', {
      nativeEvent: { focusedField: 'ExpiryDate' },
    });
    expect(TextInputState.currentlyFocusedInput()).not.toBeNull();
    fireEvent(node, 'onFocusChange', { nativeEvent: { focusedField: '' } });
    expect(onBlur).toHaveBeenCalledWith();
    expect(TextInputState.currentlyFocusedInput()).toBeNull();
  });

  it('blurs the native view when it unmounts while focused', () => {
    const view = render(<CardField />);
    const node = cardNode(view);
    fireEvent(node, 'onFocusChange', {
      nativeEvent: { focusedField: 'Cvc' },
    });
    view.unmount();
    expect(dispatch).toHaveBeenCalledWith(expect.any(Number), 'blur', []);
    expect(TextInputState.currentlyFocusedInput()).toBeNull();
  });

  it('does not blur on unmount when the field is not focused', () => {
    const view = render(<CardField />);
    view.unmount();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('accepts focus events when no focus callbacks are set', () => {
    const view = render(<CardField />);
    fireEvent(cardNode(view), 'onFocusChange', {
      nativeEvent: { focusedField: 'PostalCode' },
    });
    fireEvent(cardNode(view), 'onFocusChange', {
      nativeEvent: { focusedField: '' },
    });
    expect(TextInputState.currentlyFocusedInput()).toBeNull();
  });

  it('ignores focus and clear after the native view is gone', () => {
    const ref = createRef<CardFieldInput.Methods>();
    const view = render(<CardField ref={ref} />);
    const methods = ref.current;
    view.unmount();
    methods?.focus();
    methods?.blur();
    methods?.clear();
    expect(dispatch).not.toHaveBeenCalled();
  });
});

describe('CardForm', () => {
  it('ignores Android props on iOS and keeps postal code enabled', () => {
    const ref = createRef<CardFormView.Methods>();
    const view = render(
      <CardForm
        ref={ref}
        disabled
        autofocus
        dangerouslyGetFullCardDetails
        androidPlaceholders={{ number: 'PAN', postalCode: 'ZIP' }}
        androidDefaultValues={{ countryCode: 'US' }}
        {...({ postalCodeEnabled: false } as CardFormProps)}
      />
    );
    const node = formNode(view);
    expect(node.props.postalCodeEnabled).toBe(true);
    expect(node.props.placeholders).toEqual({
      number: undefined,
      expiration: undefined,
      cvc: undefined,
      postalCode: undefined,
    });
    expect(node.props.defaultValues).toEqual({ countryCode: undefined });
    expect(node.props.disabled).toBe(true);
    expect(node.props.autofocus).toBe(true);

    ref.current?.clear();
    ref.current?.blur();
    ref.current?.focus();
    expect(dispatch).toHaveBeenCalledWith(expect.any(Number), 'clear', []);
    expect(dispatch).toHaveBeenCalledWith(expect.any(Number), 'blur', []);
    expect(dispatch).toHaveBeenCalledWith(expect.any(Number), 'focus', []);
  });

  it('passes Android placeholders and default country', () => {
    Platform.OS = 'android';
    const view = render(
      <CardForm
        androidPlaceholders={{
          number: 'PAN',
          expiration: 'MM/YY',
          cvc: 'CVC',
          postalCode: 'ZIP',
        }}
        androidDefaultValues={{ countryCode: 'US' }}
      />
    );
    const node = formNode(view);
    expect(node.props.placeholders).toEqual({
      number: 'PAN',
      expiration: 'MM/YY',
      cvc: 'CVC',
      postalCode: 'ZIP',
    });
    expect(node.props.defaultValues).toEqual({ countryCode: 'US' });
  });

  it('leaves Android placeholder fields empty when none are set', () => {
    Platform.OS = 'android';
    const view = render(<CardForm />);
    expect(formNode(view).props.placeholders.number).toBeUndefined();
    expect(formNode(view).props.defaultValues.countryCode).toBeUndefined();
    expect(formNode(view).props.autofocus).toBe(false);
    expect(formNode(view).props.disabled).toBe(false);
    expect(formNode(view).props.dangerouslyGetFullCardDetails).toBe(false);
  });

  it('maps a completed form and warns for full card details', () => {
    const onFormComplete = jest.fn();
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const view = render(<CardForm onFormComplete={onFormComplete} />);
    fireEvent(formNode(view), 'onFormComplete', {
      nativeEvent: {
        card: {
          last4: '4242',
          expiryMonth: 1,
          expiryYear: 30,
          complete: true,
          brand: 'Visa',
          country: 'US',
          postalCode: '94107',
          number: '',
          cvc: '123',
        },
      },
    });
    expect(onFormComplete).toHaveBeenCalledWith({
      last4: '4242',
      expiryMonth: 1,
      expiryYear: 30,
      complete: true,
      brand: 'Visa',
      country: 'US',
      postalCode: '94107',
      number: '',
      cvc: '123',
    });
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('dangerouslyGetFullCardDetails')
    );
  });

  it('maps an incomplete form without full card details', () => {
    const onFormComplete = jest.fn();
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const view = render(<CardForm onFormComplete={onFormComplete} />);
    fireEvent(formNode(view), 'onFormComplete', {
      nativeEvent: {
        card: {
          last4: '',
          expiryMonth: 0,
          expiryYear: 0,
          complete: false,
          brand: 'Unknown',
          country: '',
          postalCode: '',
        },
      },
    });
    expect(onFormComplete).toHaveBeenCalledWith(
      expect.objectContaining({ complete: false, brand: 'Unknown' })
    );
    expect(onFormComplete.mock.calls[0][0].number).toBeUndefined();
    expect(warn).not.toHaveBeenCalled();

    const bare = render(<CardForm />);
    fireEvent(formNode(bare), 'onFormComplete', {
      nativeEvent: {
        card: {
          last4: '4242',
          expiryMonth: 1,
          expiryYear: 30,
          complete: true,
          brand: 'Visa',
          country: 'US',
          postalCode: '94107',
          cvc: '123',
        },
      },
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it('skips the full-card warning outside development', () => {
    (global as { __DEV__?: boolean }).__DEV__ = false;
    const onFormComplete = jest.fn();
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const view = render(<CardForm onFormComplete={onFormComplete} />);
    fireEvent(formNode(view), 'onFormComplete', {
      nativeEvent: {
        card: {
          last4: '4242',
          expiryMonth: 1,
          expiryYear: 30,
          complete: true,
          brand: 'Visa',
          country: 'US',
          postalCode: '94107',
          number: '4242424242424242',
        },
      },
    });
    expect(onFormComplete).toHaveBeenCalledWith({
      last4: '4242',
      expiryMonth: 1,
      expiryYear: 30,
      complete: true,
      brand: 'Visa',
      country: 'US',
      postalCode: '94107',
      number: '4242424242424242',
      cvc: '',
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it('tracks focus so keyboard dismissal can blur the form', () => {
    const view = render(<CardForm />);
    const node = formNode(view);
    fireEvent(node, 'onFocusChange', {
      nativeEvent: { focusedField: 'Cvc' },
    });
    const focused = TextInputState.currentlyFocusedInput();
    expect(focused).not.toBeNull();
    TextInputState.blurTextInput(focused);
    expect(TextInputState.currentlyFocusedInput()).toBeNull();
    fireEvent(node, 'onFocusChange', { nativeEvent: { focusedField: '' } });
    expect(TextInputState.currentlyFocusedInput()).toBeNull();
  });

  it('blurs on unmount only while the form is focused', () => {
    const idle = render(<CardForm />);
    idle.unmount();
    expect(dispatch).not.toHaveBeenCalled();

    const view = render(<CardForm />);
    fireEvent(formNode(view), 'onFocusChange', {
      nativeEvent: { focusedField: 'CardNumber' },
    });
    view.unmount();
    expect(dispatch).toHaveBeenCalledWith(expect.any(Number), 'blur', []);
  });
});

describe('AuBECSDebitForm', () => {
  it('forwards completion details and style', () => {
    const onComplete = jest.fn();
    const view = render(
      <AuBECSDebitForm
        companyName="Example Pty"
        formStyle={{ backgroundColor: '#fff', borderRadius: 4 }}
        onComplete={onComplete}
        testID="becs"
      />
    );
    const node = view.getByTestId('becs');
    expect(node.props.companyName).toBe('Example Pty');
    expect(node.props.formStyle).toEqual({
      backgroundColor: '#fff',
      borderRadius: 4,
    });
    fireEvent(node, 'onCompleteAction', {
      nativeEvent: {
        accountNumber: '000123456',
        bsbNumber: '000000',
        email: 'ada@example.com',
        name: 'Ada Lovelace',
      },
    });
    expect(onComplete).toHaveBeenCalledWith({
      accountNumber: '000123456',
      bsbNumber: '000000',
      email: 'ada@example.com',
      name: 'Ada Lovelace',
    });
  });

  it('passes an empty style object when formStyle is omitted', () => {
    const view = render(
      <AuBECSDebitForm companyName="Example Pty" onComplete={jest.fn()} />
    );
    expect(
      view.UNSAFE_getByType('AuBECSDebitForm' as never).props.formStyle
    ).toEqual({});
  });
});

describe('CardField props type', () => {
  it('accepts a disabled field', () => {
    const props: CardFieldProps = { disabled: true };
    const view = render(<CardField {...props} />);
    expect(cardNode(view).props.disabled).toBe(true);
  });
});
