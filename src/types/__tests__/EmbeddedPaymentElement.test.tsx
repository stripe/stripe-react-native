import React from 'react';
import * as ReactNative from 'react-native';
import { render, renderHook, waitFor } from '@testing-library/react-native';
import {
  createStripeClient,
  StripeClientProvider,
} from '@stripe/react-native-core';
import { useEmbeddedPaymentElement } from '../EmbeddedPaymentElement';
import type { EmbeddedPaymentElementConfiguration } from '../EmbeddedPaymentElement';
import type { IntentConfiguration } from '../PaymentSheet';
import { NativeStripePaymentsModule as NativeStripeSdkModule } from '@stripe/react-native-payments';

jest.mock('../../events', () => ({
  addListener: () => ({ remove: jest.fn() }),
}));

jest.mock(
  '@stripe/react-native-payments/src/specs/NativeStripePaymentsModule',
  () => ({
    __esModule: true,
    default: {
      createEmbeddedPaymentElement: jest.fn(async () => null),
      confirmEmbeddedPaymentElement: jest.fn(async () => ({
        status: 'canceled',
      })),
      clearEmbeddedPaymentOption: jest.fn(),
      updateEmbeddedPaymentElement: jest.fn(async () => null),
      customPaymentMethodResultCallback: jest.fn(),
      intentCreationCallback: jest.fn(),
      confirmationTokenCreationCallback: jest.fn(),
    },
  })
);

jest.mock(
  '@stripe/react-native-payments/src/specs/NativeEmbeddedPaymentElement',
  () => {
    const MockReact = require('react');
    const { View } = require('react-native');

    return {
      __esModule: true,
      default: function MockEmbeddedPaymentElement(
        props: Record<string, unknown>
      ) {
        return MockReact.createElement(View, props);
      },
      Commands: {
        confirm: jest.fn(),
        clearPaymentOption: jest.fn(),
        update: jest.fn(),
      },
    };
  }
);

jest.mock(
  '@stripe/react-native-core/src/specs/NativeStripeCoreSdkModule',
  () => ({
    __esModule: true,
    default: {
      initialise: jest.fn(async () => undefined),
      configure: jest.fn(async () => undefined),
      createRadarSession: jest.fn(async () => ({ id: 'rse_embedded' })),
    },
  })
);

const native = NativeStripeSdkModule as unknown as {
  createEmbeddedPaymentElement: jest.Mock;
  confirmEmbeddedPaymentElement: jest.Mock;
};

const intentConfig = {
  confirmHandler: jest.fn(),
} as unknown as IntentConfiguration;
const configuration: EmbeddedPaymentElementConfiguration = {
  merchantDisplayName: 'Example, Inc.',
};

function Host() {
  return useEmbeddedPaymentElement(intentConfig, configuration)
    .embeddedPaymentElementView;
}

const nestedClient = {
  publishableKey: 'pk_test_embedded_nested',
  stripeAccountId: 'acct_nested',
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

it('sends the nested provider client on the module call and the view prop', async () => {
  const root = createStripeClient({
    publishableKey: 'pk_test_embedded_root',
  });
  const nested = createStripeClient(nestedClient);
  const { UNSAFE_getByType } = render(
    <StripeClientProvider client={root}>
      <StripeClientProvider client={nested}>
        <Host />
      </StripeClientProvider>
    </StripeClientProvider>
  );

  await waitFor(() => {
    expect(native.createEmbeddedPaymentElement).toHaveBeenCalledWith(
      intentConfig,
      configuration,
      nestedClient
    );
  });
  await waitFor(() => {
    expect(UNSAFE_getByType(ReactNative.View).props.client).toEqual(
      nestedClient
    );
  });
});

it('calls confirmEmbeddedPaymentElement with -1 and null', async () => {
  const previous = ReactNative.Platform.OS;
  ReactNative.Platform.OS = 'ios';
  try {
    const { result } = renderHook(() =>
      useEmbeddedPaymentElement(intentConfig, configuration)
    );
    await waitFor(async () => {
      await result.current.confirm();
    });
    expect(native.confirmEmbeddedPaymentElement).toHaveBeenCalledWith(-1, null);
  } finally {
    ReactNative.Platform.OS = previous;
  }
});
