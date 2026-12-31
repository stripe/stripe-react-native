import React, { createRef } from 'react';
import * as ReactNative from 'react-native';
import { fireEvent, render } from '@testing-library/react-native';
// @ts-expect-error TextInputState has no type definition
import TextInputState from 'react-native/Libraries/Components/TextInput/TextInputState';
import { CardBrand, CardField, CardFieldInput } from '../src';
import type { CardFieldProps } from '../src';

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
    expect(node.props.client).toBeUndefined();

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

  it('maps card details, including an empty postal code', () => {
    const onCardChange = jest.fn();
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const view = render(<CardField onCardChange={onCardChange} />);
    fireEvent(cardNode(view), 'onCardChange', {
      nativeEvent: {
        card: {
          ...partialCard,
          postalCode: '94107',
        },
      },
    });
    expect(onCardChange).toHaveBeenCalledWith(
      expect.objectContaining({
        last4: '4242',
        postalCode: '94107',
        complete: false,
      })
    );
    expect(onCardChange.mock.calls[0][0].number).toBeUndefined();
    fireEvent(cardNode(view), 'onCardChange', {
      nativeEvent: {
        card: { ...partialCard, postalCode: '' },
      },
    });
    expect(onCardChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ postalCode: '' })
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
          number: 'present',
          cvc: 'set',
        },
      },
    });
    expect(onCardChange.mock.calls[0][0].number).toBe('present');
    expect(onCardChange.mock.calls[0][0].complete).toBe(true);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('dangerouslyGetFullCardDetails')
    );
    expect(JSON.stringify(warn.mock.calls)).not.toContain('present');
  });

  it('skips the full-card warning outside development', () => {
    (global as { __DEV__?: boolean }).__DEV__ = false;
    const onCardChange = jest.fn();
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const view = render(<CardField onCardChange={onCardChange} />);
    fireEvent(cardNode(view), 'onCardChange', {
      nativeEvent: {
        card: { ...partialCard, complete: true, cvc: 'set' },
      },
    });
    expect(onCardChange.mock.calls[0][0].cvc).toBe('set');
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
        card: { ...partialCard, complete: true, number: 'present' },
      },
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it('clears TextInputState when native reports a blur', () => {
    const onFocus = jest.fn();
    const onBlur = jest.fn();
    const view = render(<CardField onFocus={onFocus} onBlur={onBlur} />);
    const node = cardNode(view);
    fireEvent(node, 'onFocusChange', {
      nativeEvent: { focusedField: 'CardNumber' },
    });
    expect(onFocus).toHaveBeenCalledWith('CardNumber');
    expect(TextInputState.currentlyFocusedInput()).not.toBeNull();

    fireEvent(node, 'onFocusChange', { nativeEvent: { focusedField: '' } });
    expect(onBlur).toHaveBeenCalledWith();
    expect(TextInputState.currentlyFocusedInput()).toBeNull();
  });

  it('registers the field while mounted and unregisters it on unmount', () => {
    const view = render(<CardField />);
    const node = cardNode(view);
    const host = node.parent?.instance;
    expect(host).toBeTruthy();
    expect(TextInputState.isTextInput(host)).toBe(true);

    view.unmount();
    expect(TextInputState.isTextInput(host)).toBe(false);
  });

  it('blurs the native view when it unmounts while focused', () => {
    const view = render(<CardField />);
    fireEvent(cardNode(view), 'onFocusChange', {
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

  it('ignores focus, blur, and clear after the native view is gone', () => {
    const ref = createRef<CardFieldInput.Methods>();
    const view = render(<CardField ref={ref} />);
    const methods = ref.current;
    view.unmount();
    methods?.focus();
    methods?.blur();
    methods?.clear();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('accepts a disabled field', () => {
    const props: CardFieldProps = { disabled: true };
    const view = render(<CardField {...props} />);
    expect(cardNode(view).props.disabled).toBe(true);
  });
});
