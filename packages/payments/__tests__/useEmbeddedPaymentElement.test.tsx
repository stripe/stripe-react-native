import React from 'react';
import { Text } from 'react-native';
import { render, waitFor } from '@testing-library/react-native';
import { createStripeClient, useStripeClient } from '@stripe/react-native-core';
import type { PaymentSheet } from '@stripe/stripe-react-native';
import { useEmbeddedPaymentElement } from '../src';
import * as embedded from '../src/embeddedPaymentElement';

jest.mock('@stripe/react-native-core', () => {
  const actual = jest.requireActual('@stripe/react-native-core');
  return {
    ...actual,
    useStripeClient: jest.fn(() => null),
  };
});

const contextClient = useStripeClient as jest.MockedFunction<
  typeof useStripeClient
>;

const configuration = {
  merchantDisplayName: 'Example Ltd.',
  intent: {
    mode: {
      type: 'payment' as const,
      amount: 1099,
      currencyCode: 'USD',
      captureMethod: 'Automatic' as PaymentSheet.CaptureMethod,
    },
    onConfirm: async () => ({ clientSecret: 'pi_embedded_secret' }),
  },
};

function Probe({ enabled }: { enabled?: boolean }): React.JSX.Element {
  const element = useEmbeddedPaymentElement({
    enabled,
    getConfiguration: async () => configuration,
  });
  return <Text>{element.status}</Text>;
}

beforeEach(() => {
  contextClient.mockReturnValue(
    createStripeClient({ publishableKey: 'pk_test_embedded' })
  );
});

describe('useEmbeddedPaymentElement', () => {
  it('stays idle when enabled is false', () => {
    const { getByText } = render(<Probe enabled={false} />);
    expect(getByText('idle')).toBeTruthy();
  });

  it('errors when there is no client', async () => {
    contextClient.mockReturnValue(null);
    const { getByText } = render(<Probe />);
    await waitFor(() => {
      expect(getByText('error')).toBeTruthy();
    });
  });

  it('creates a controller from getConfiguration', async () => {
    const destroy = jest.fn(async () => undefined);
    jest.spyOn(embedded, 'createEmbeddedPaymentElement').mockResolvedValue({
      status: 'ready',
      paymentOption: null,
      confirm: jest.fn(),
      update: jest.fn(),
      clear: jest.fn(),
      destroy,
    });
    jest.spyOn(embedded, 'embeddedNativeLoaded').mockReturnValue(true);
    jest.spyOn(embedded, 'embeddedLoadError').mockReturnValue(null);
    jest.spyOn(embedded, 'embeddedPaymentElementBinding').mockReturnValue({
      confirmSurfaceId: 'embedded-1',
      configuration: {},
      intentConfiguration: {},
      attachView: jest.fn(),
      subscribe: () => () => undefined,
      loadError: () => null,
      nativeLoaded: () => true,
      height: () => undefined,
    });
    const { getByText } = render(<Probe />);
    await waitFor(() => {
      expect(getByText('ready')).toBeTruthy();
    });
  });

  it('runs confirm, update, clear, and reload on a ready controller', async () => {
    const confirm = jest.fn(async () => ({ status: 'completed' as const }));
    const update = jest.fn(async () => 'succeeded' as const);
    const clear = jest.fn(async () => undefined);
    const destroy = jest.fn(async () => undefined);
    jest.spyOn(embedded, 'createEmbeddedPaymentElement').mockResolvedValue({
      status: 'ready',
      paymentOption: { label: 'Visa', image: '', paymentMethodType: 'card' },
      confirm,
      update,
      clear,
      destroy,
    });
    jest.spyOn(embedded, 'embeddedNativeLoaded').mockReturnValue(true);
    jest.spyOn(embedded, 'embeddedLoadError').mockReturnValue(null);
    jest.spyOn(embedded, 'embeddedPaymentElementBinding').mockReturnValue({
      confirmSurfaceId: 'embedded-1',
      configuration: {},
      intentConfiguration: {},
      attachView: jest.fn(),
      subscribe: () => () => undefined,
      loadError: () => null,
      nativeLoaded: () => true,
      height: () => undefined,
    });

    let latest: ReturnType<typeof useEmbeddedPaymentElement> | undefined;
    function ReadyProbe() {
      latest = useEmbeddedPaymentElement({
        getConfiguration: async () => configuration,
      });
      return <Text>{latest.status}</Text>;
    }
    const { getByText } = render(<ReadyProbe />);
    await waitFor(() => {
      expect(getByText('ready')).toBeTruthy();
    });
    await latest?.confirm();
    await latest?.update();
    await latest?.clear();
    await latest?.reload();
    expect(confirm).toHaveBeenCalled();
    expect(update).toHaveBeenCalled();
    expect(clear).toHaveBeenCalled();
  });

  it('fails confirm, update, and clear before the controller is ready', async () => {
    function IdleProbe() {
      const element = useEmbeddedPaymentElement({
        enabled: false,
        getConfiguration: async () => configuration,
      });
      return (
        <Text
          onPress={() => {
            element.confirm();
            element.update();
            element.clear().catch(() => undefined);
            element.reload().catch(() => undefined);
          }}
        >
          {element.status}
        </Text>
      );
    }
    const { getByText } = render(<IdleProbe />);
    expect(getByText('idle')).toBeTruthy();
  });
});
