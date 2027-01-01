import React from 'react';
import { render } from '@testing-library/react-native';
import { EmbeddedPaymentElementView } from '../src';
import * as embedded from '../src/embeddedPaymentElement';

jest.mock('../src/specs/NativeEmbeddedPaymentElement', () => {
  const ReactNative = require('react-native');
  const ReactLib = require('react');
  const Native = (props: Record<string, unknown>) =>
    ReactLib.createElement(ReactNative.View, {
      testID: 'embedded-native-view',
      ...props,
    });
  return {
    __esModule: true,
    default: Native,
    Commands: {
      confirm: jest.fn(),
      clearPaymentOption: jest.fn(),
      update: jest.fn(),
    },
  };
});

function binding(id: string, intentAmount: number) {
  return {
    confirmSurfaceId: id,
    configuration: { confirmSurfaceId: id },
    intentConfiguration: {
      confirmSurfaceId: id,
      mode: { amount: intentAmount },
    },
    attachView: jest.fn(),
    subscribe: () => () => undefined,
    loadError: () => null,
    nativeLoaded: () => true,
    height: () => 120,
  };
}

describe('EmbeddedPaymentElementView', () => {
  it('renders nothing without a controller', () => {
    const { toJSON } = render(
      <EmbeddedPaymentElementView
        element={{ reload: async () => undefined, controller: null } as never}
      />
    );
    expect(toJSON()).toBeNull();
  });

  it('keeps the first intent on the native view and applies the stored height', () => {
    const first = binding('embedded-9', 1099);
    jest
      .spyOn(embedded, 'embeddedPaymentElementBinding')
      .mockReturnValue(first);
    const element = {
      status: 'ready',
      paymentOption: null,
      confirm: jest.fn(),
      update: jest.fn(),
      clear: jest.fn(),
      destroy: jest.fn(),
    } as never;
    const { getByTestId, rerender } = render(
      <EmbeddedPaymentElementView element={element} />
    );
    const view = getByTestId('embedded-native-view');
    expect(view.props.configuration).toEqual({
      confirmSurfaceId: 'embedded-9',
    });
    expect(view.props.intentConfiguration.mode.amount).toBe(1099);
    expect(view.props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({ height: 120 })])
    );

    jest
      .spyOn(embedded, 'embeddedPaymentElementBinding')
      .mockReturnValue(binding('embedded-9', 2099));
    rerender(<EmbeddedPaymentElementView element={element} />);
    expect(
      getByTestId('embedded-native-view').props.intentConfiguration.mode.amount
    ).toBe(1099);
  });

  it('attaches native commands and reloads the view when the binding ticks', () => {
    const subscribe = jest.fn((listener: () => void) => {
      listener();
      return () => undefined;
    });
    const attachView = jest.fn();
    jest.spyOn(embedded, 'embeddedPaymentElementBinding').mockReturnValue({
      confirmSurfaceId: 'embedded-9',
      configuration: { confirmSurfaceId: 'embedded-9' },
      intentConfiguration: { confirmSurfaceId: 'embedded-9' },
      attachView,
      subscribe,
      loadError: () => null,
      nativeLoaded: () => true,
      height: () => undefined,
    });
    const { unmount } = render(
      <EmbeddedPaymentElementView
        element={
          {
            status: 'ready',
            paymentOption: null,
            confirm: jest.fn(),
            update: jest.fn(),
            clear: jest.fn(),
            destroy: jest.fn(),
          } as never
        }
      />
    );
    expect(attachView).toHaveBeenCalled();
    const attached = attachView.mock.calls[0][0];
    attached.confirm();
    attached.clearPaymentOption();
    attached.update('{}');
    unmount();
    expect(attachView).toHaveBeenLastCalledWith(null);
  });
});
