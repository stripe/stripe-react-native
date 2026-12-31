import React, { createRef } from 'react';
import * as ReactNative from 'react-native';
import { fireEvent, render } from '@testing-library/react-native';
// @ts-expect-error TextInputState has no type definition
import TextInputState from 'react-native/Libraries/Components/TextInput/TextInputState';
import { AuBECSDebitForm, CardBrand, CardForm, CardFormView } from '../src';
import type { AuBECSDebitFormProps, CardFormProps } from '../src';

const dispatch = jest.fn();

beforeEach(() => {
  dispatch.mockReset();
  jest
    .spyOn(ReactNative.UIManager, 'dispatchViewManagerCommand')
    .mockImplementation(dispatch);
});

afterEach(() => {
  jest.restoreAllMocks();
  (global as { __DEV__?: boolean }).__DEV__ = true;
});

function formNode(view: ReturnType<typeof render>) {
  return view.UNSAFE_getByType('CardForm' as never);
}

describe('CardForm', () => {
  it('passes defaults, keeps postal code enabled, and keeps the ref commands', () => {
    const ref = createRef<CardFormView.Methods>();
    const view = render(
      <CardForm
        ref={ref}
        preferredNetworks={[CardBrand.Visa]}
        cardStyle={{ backgroundColor: '#fff' }}
      />
    );
    const node = formNode(view);
    expect(node.props.autofocus).toBe(false);
    expect(node.props.postalCodeEnabled).toBe(true);
    expect(node.props.disabled).toBe(false);
    expect(node.props.dangerouslyGetFullCardDetails).toBe(false);
    expect(node.props.preferredNetworks).toEqual([CardBrand.Visa]);
    expect(node.props.cardStyle).toEqual(
      expect.objectContaining({ backgroundColor: '#fff' })
    );
    expect(node.props.client).toBeUndefined();
    expect(node.props.placeholders).toEqual({
      number: undefined,
      expiration: undefined,
      cvc: undefined,
      postalCode: undefined,
    });
    expect(node.props.defaultValues).toEqual({ countryCode: undefined });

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

  it('maps androidPlaceholders and androidDefaultValues onto native props', () => {
    const view = render(
      <CardForm
        autofocus
        disabled
        dangerouslyGetFullCardDetails
        androidPlaceholders={{
          number: 'PAN',
          expiration: 'MM/YY',
          cvc: 'CVC',
          postalCode: 'ZIP',
        }}
        androidDefaultValues={{ countryCode: 'US' }}
        {...({ postalCodeEnabled: false } as CardFormProps)}
      />
    );
    const node = formNode(view);
    expect(node.props.autofocus).toBe(true);
    expect(node.props.disabled).toBe(true);
    expect(node.props.dangerouslyGetFullCardDetails).toBe(true);
    expect(node.props.postalCodeEnabled).toBe(true);
    expect(node.props.placeholders).toEqual({
      number: 'PAN',
      expiration: 'MM/YY',
      cvc: 'CVC',
      postalCode: 'ZIP',
    });
    expect(node.props.defaultValues).toEqual({ countryCode: 'US' });
    expect(node.props.androidPlaceholders).toBeUndefined();
    expect(node.props.androidDefaultValues).toBeUndefined();
  });

  it('maps a completed form without full card details', () => {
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
    });
    expect(onFormComplete.mock.calls[0][0].number).toBeUndefined();
    expect(warn).not.toHaveBeenCalled();
  });

  it('warns when full card details are complete', () => {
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
          number: 'present',
          cvc: 'set',
        },
      },
    });
    expect(onFormComplete.mock.calls[0][0].number).toBe('present');
    expect(onFormComplete.mock.calls[0][0].cvc).toBe('set');
    expect(onFormComplete.mock.calls[0][0].complete).toBe(true);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('dangerouslyGetFullCardDetails')
    );
    expect(JSON.stringify(warn.mock.calls)).not.toContain('present');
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
          cvc: 'set',
        },
      },
    });
    expect(onFormComplete.mock.calls[0][0].cvc).toBe('set');
    expect(warn).not.toHaveBeenCalled();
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
          number: 'present',
        },
      },
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it('clears TextInputState when native reports a blur', () => {
    const view = render(<CardForm />);
    const node = formNode(view);
    fireEvent(node, 'onFocusChange', {
      nativeEvent: { focusedField: 'CardNumber' },
    });
    expect(TextInputState.currentlyFocusedInput()).not.toBeNull();

    fireEvent(node, 'onFocusChange', { nativeEvent: { focusedField: '' } });
    expect(TextInputState.currentlyFocusedInput()).toBeNull();
  });

  it('registers the form while mounted and unregisters it on unmount', () => {
    const view = render(<CardForm />);
    const node = formNode(view);
    const host = node.parent?.instance;
    expect(host).toBeTruthy();
    expect(TextInputState.isTextInput(host)).toBe(true);

    view.unmount();
    expect(TextInputState.isTextInput(host)).toBe(false);
  });

  it('blurs the native view when it unmounts while focused', () => {
    const view = render(<CardForm />);
    fireEvent(formNode(view), 'onFocusChange', {
      nativeEvent: { focusedField: 'Cvc' },
    });
    view.unmount();
    expect(dispatch).toHaveBeenCalledWith(expect.any(Number), 'blur', []);
    expect(TextInputState.currentlyFocusedInput()).toBeNull();
  });

  it('does not blur on unmount when the form is not focused', () => {
    const view = render(<CardForm />);
    view.unmount();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('ignores focus, blur, and clear after the native view is gone', () => {
    const ref = createRef<CardFormView.Methods>();
    const view = render(<CardForm ref={ref} />);
    const methods = ref.current;
    view.unmount();
    methods?.focus();
    methods?.blur();
    methods?.clear();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('accepts a disabled form', () => {
    const props: CardFormProps = { disabled: true };
    const view = render(<CardForm {...props} />);
    expect(formNode(view).props.disabled).toBe(true);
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
    expect(node.props.client).toBeUndefined();
    fireEvent(node, 'onCompleteAction', {
      nativeEvent: {
        accountNumber: 'present',
        bsbNumber: 'set',
        email: 'ada@example.com',
        name: 'Ada Lovelace',
      },
    });
    expect(onComplete).toHaveBeenCalledWith({
      accountNumber: 'present',
      bsbNumber: 'set',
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

  it('accepts the public props type', () => {
    const props: AuBECSDebitFormProps = {
      companyName: 'Example Pty',
      onComplete: jest.fn(),
    };
    const view = render(<AuBECSDebitForm {...props} />);
    expect(
      view.UNSAFE_getByType('AuBECSDebitForm' as never).props.companyName
    ).toBe('Example Pty');
  });
});
