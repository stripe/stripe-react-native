import React from 'react';
import { Platform } from 'react-native';
import { act, render } from '@testing-library/react-native';
import { useEmbeddedPaymentElement } from '../EmbeddedPaymentElement';
import * as PaymentSheet from '../PaymentSheet';

const mockListeners: Record<string, Set<(payload: any) => void>> = {};

jest.mock('../../events', () => ({
  addListener: jest.fn((event: string, handler: (payload: any) => void) => {
    (mockListeners[event] ??= new Set()).add(handler);
    return { remove: () => mockListeners[event]?.delete(handler) };
  }),
}));

jest.mock('../../specs/NativeStripeSdkModule', () => ({
  __esModule: true,
  default: {
    createEmbeddedPaymentElement: jest.fn(async () => {}),
    updateEmbeddedPaymentElement: jest.fn(async () => {}),
    intentCreationCallback: jest.fn(),
    confirmationTokenCreationCallback: jest.fn(),
  },
}));

jest.mock('../../specs/NativeEmbeddedPaymentElement', () => {
  const { forwardRef, useImperativeHandle } = require('react');
  return {
    __esModule: true,
    default: forwardRef((_props: unknown, ref: unknown) => {
      useImperativeHandle(ref, () => ({}));
      return null;
    }),
    Commands: { update: jest.fn() },
  };
});

const emit = (event: string, payload: unknown) =>
  mockListeners[event]?.forEach((handler) => handler(payload));

const mode = {
  type: 'payment' as const,
  amount: 1099,
  currencyCode: 'USD',
  captureMethod: PaymentSheet.CaptureMethod.Automatic,
};
const configuration = { merchantDisplayName: 'Example, Inc.' };
const originalOS = Platform.OS;

afterEach(() => {
  Platform.OS = originalOS;
  Object.keys(mockListeners).forEach((event) => delete mockListeners[event]);
});

const renderElement = async (
  intentConfig: PaymentSheet.IntentConfiguration
) => {
  let element!: ReturnType<typeof useEmbeddedPaymentElement>;
  const Harness = () => {
    element = useEmbeddedPaymentElement(intentConfig, configuration);
    return element.embeddedPaymentElementView;
  };
  render(<Harness />);
  await act(async () => {});
  return element;
};

describe.each(['ios', 'android'] as const)('update() on %s', (os) => {
  beforeEach(() => {
    Platform.OS = os;
  });

  it('replaces the confirmHandler', async () => {
    const initialHandler = jest.fn();
    const updatedHandler = jest.fn();
    const element = await renderElement({
      mode,
      confirmHandler: initialHandler,
    });

    element.update({
      mode: { ...mode, amount: 2099 },
      confirmHandler: updatedHandler,
    });
    emit('onConfirmHandlerCallback', {
      paymentMethod: { id: 'pm_123' },
      shouldSavePaymentMethod: false,
    });

    expect(updatedHandler).toHaveBeenCalledTimes(1);
    expect(initialHandler).not.toHaveBeenCalled();
  });

  it('replaces the confirmationTokenConfirmHandler', async () => {
    const initialHandler = jest.fn();
    const updatedHandler = jest.fn();
    const element = await renderElement({
      mode,
      confirmationTokenConfirmHandler: initialHandler,
    });

    element.update({
      mode: { ...mode, amount: 2099 },
      confirmationTokenConfirmHandler: updatedHandler,
    });
    emit('onConfirmationTokenHandlerCallback', {
      confirmationToken: { id: 'ctoken_123' },
    });

    expect(updatedHandler).toHaveBeenCalledTimes(1);
    expect(initialHandler).not.toHaveBeenCalled();
  });
});
