import React from 'react';
import { Platform } from 'react-native';
import { act, render, renderHook } from '@testing-library/react-native';
import { Commands } from '../../specs/NativeEmbeddedPaymentElement';
import NativeStripeSdk from '../../specs/NativeStripeSdkModule';
import {
  useEmbeddedPaymentElement,
  type EmbeddedPaymentElementConfiguration,
  type UseEmbeddedPaymentElementResult,
} from '../EmbeddedPaymentElement';
import type { IntentConfiguration } from '../PaymentSheet';

jest.mock('../../events', () => ({
  addListener: jest.fn(() => ({ remove: jest.fn() })),
}));
jest.mock('../../specs/NativeEmbeddedPaymentElement', () => ({
  __esModule: true,
  default: require('react-native').View,
  Commands: {
    confirm: jest.fn(),
    clearPaymentOption: jest.fn(),
    update: jest.fn(),
  },
}));
jest.mock('../../specs/NativeStripeSdkModule', () => ({
  __esModule: true,
  default: {
    createEmbeddedPaymentElement: jest.fn(async () => undefined),
    clearEmbeddedPaymentOption: jest.fn(async () => undefined),
  },
}));

const intentConfig = {
  mode: { type: 'setup', currencyCode: 'USD' },
} as IntentConfiguration;
const configuration: EmbeddedPaymentElementConfiguration = {
  merchantDisplayName: 'Example Inc.',
};
const clearCommand = Commands.clearPaymentOption as jest.Mock;
const clearModuleMethod =
  NativeStripeSdk.clearEmbeddedPaymentOption as jest.Mock;
const previousPlatform = Platform.OS;

let element: UseEmbeddedPaymentElementResult;

function Checkout() {
  element = useEmbeddedPaymentElement(intentConfig, configuration);
  return element.embeddedPaymentElementView;
}

beforeEach(() => {
  jest.clearAllMocks();
});

afterEach(() => {
  Platform.OS = previousPlatform;
});

describe('useEmbeddedPaymentElement clearPaymentOption', () => {
  it('sends the view command and resolves on Android', async () => {
    Platform.OS = 'android' as any;
    render(<Checkout />);
    await act(async () => {});

    const cleared = element.clearPaymentOption();

    expect(clearCommand).toHaveBeenCalledTimes(1);
    expect(clearCommand.mock.calls[0][0]).toBeTruthy();
    expect(clearModuleMethod).not.toHaveBeenCalled();
    await expect(cleared).resolves.toBeUndefined();
  });

  it('rejects on Android when the view is not mounted', async () => {
    Platform.OS = 'android' as any;
    const { result } = renderHook(() =>
      useEmbeddedPaymentElement(intentConfig, configuration)
    );
    await act(async () => {});

    await expect(result.current.clearPaymentOption()).rejects.toThrow(
      'Unable to find Android view handle'
    );

    expect(clearCommand).not.toHaveBeenCalled();
  });

  it('calls the module method and not the view command on iOS', async () => {
    Platform.OS = 'ios' as any;
    render(<Checkout />);
    await act(async () => {});

    await expect(element.clearPaymentOption()).resolves.toBeUndefined();

    expect(clearModuleMethod).toHaveBeenCalledTimes(1);
    expect(clearCommand).not.toHaveBeenCalled();
  });
});
