import React from 'react';
import * as ReactNative from 'react-native';
import { TurboModuleRegistry } from 'react-native';
import { render, waitFor } from '@testing-library/react-native';
import {
  createStripeClient,
  StripeClientProvider,
} from '@stripe/react-native-core';
import { PaymentMethodMessagingElement } from '../PaymentMethodMessagingElement';

let mockInitialConfigureResult: Record<string, unknown> | null = null;

const coreSdkModulePath =
  '@stripe/react-native-core/src/specs/NativeStripeCoreSdkModule';

jest.mock(
  '@stripe/react-native-payments/src/specs/NativePaymentMethodMessagingElement',
  () => {
    const MockReact = require('react');
    const { View } = require('react-native');

    return function MockPaymentMethodMessagingElement(
      props: Record<string, unknown>
    ) {
      if (mockInitialConfigureResult != null) {
        const result = mockInitialConfigureResult;
        mockInitialConfigureResult = null;
        const onConfigureResult = props.onConfigureResult as
          | ((mockPayload: unknown) => void)
          | undefined;
        onConfigureResult?.({ nativeEvent: { result } });
      }

      return MockReact.createElement(View, props);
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
      createRadarSession: jest.fn(async () => ({ id: 'rse_pmme' })),
    },
  })
);

function coreSdk() {
  return jest.requireMock(coreSdkModulePath).default as {
    initialise: jest.Mock;
    configure: jest.Mock;
    createRadarSession: jest.Mock;
  };
}

function stubStripeSdk() {
  const core = coreSdk();
  core.initialise.mockImplementation(async () => undefined);
  core.configure.mockImplementation(async () => undefined);
  core.createRadarSession.mockImplementation(async () => ({ id: 'rse_pmme' }));
  const getEnforcing =
    TurboModuleRegistry.getEnforcing.bind(TurboModuleRegistry);
  jest.spyOn(TurboModuleRegistry, 'getEnforcing').mockImplementation(((
    name: string
  ) => {
    if (name === 'StripeSdk') {
      return core;
    }
    return getEnforcing(name);
  }) as typeof TurboModuleRegistry.getEnforcing);
}

const CONFIG = { amount: 5000, currency: 'usd' } as const;

beforeEach(() => {
  jest.resetAllMocks();
  mockInitialConfigureResult = null;
  stubStripeSdk();
});

afterEach(() => {
  jest.restoreAllMocks();
});

function emitConfigure(
  view: {
    props: {
      onConfigureResult(event: {
        nativeEvent: { result: Record<string, unknown> };
      }): void;
    };
  },
  result: Record<string, unknown>
) {
  view.props.onConfigureResult({ nativeEvent: { result } });
}

it('forwards an invalid initial configuration result from the native view', () => {
  const onStateChange = jest.fn();
  mockInitialConfigureResult = {
    status: 'failed',
    message: 'currency is required',
    viewTag: 101,
  };

  render(
    <PaymentMethodMessagingElement
      configuration={CONFIG}
      onStateChange={onStateChange}
    />
  );

  expect(onStateChange).toHaveBeenCalledWith({
    status: 'failed',
    error: expect.objectContaining({ message: 'currency is required' }),
  });
});

it('forwards nested iOS error payloads and preserves code', () => {
  const onStateChange = jest.fn();
  const { UNSAFE_getByType } = render(
    <PaymentMethodMessagingElement
      configuration={CONFIG}
      onStateChange={onStateChange}
    />
  );
  emitConfigure(UNSAFE_getByType(ReactNative.View), {
    status: 'failed',
    error: { message: 'amount is required', code: 'InvalidConfiguration' },
  });
  const failed = onStateChange.mock.calls[0][0];
  expect(failed.status).toBe('failed');
  expect(failed.error.message).toBe('amount is required');
  expect(failed.error.code).toBe('InvalidConfiguration');
});

it('exposes the stripeErrorCode of an Android client mismatch', () => {
  const onStateChange = jest.fn();
  const { UNSAFE_getByType } = render(
    <PaymentMethodMessagingElement
      configuration={CONFIG}
      onStateChange={onStateChange}
    />
  );
  emitConfigure(UNSAFE_getByType(ReactNative.View), {
    status: 'failed',
    message:
      'Payment Method Messaging on Android can only use the installed Stripe client.',
    code: 'Failed',
    stripeErrorCode: 'client_mismatch',
    viewTag: 101,
  });
  const failed = onStateChange.mock.calls[0][0];
  expect(failed.status).toBe('failed');
  expect(failed.error.code).toBe('Failed');
  expect(failed.error.stripeErrorCode).toBe('client_mismatch');
});

it('forwards loaded direct configure results', () => {
  const onStateChange = jest.fn();
  const { UNSAFE_getByType } = render(
    <PaymentMethodMessagingElement
      configuration={CONFIG}
      onStateChange={onStateChange}
    />
  );
  emitConfigure(UNSAFE_getByType(ReactNative.View), { status: 'loaded' });
  expect(onStateChange).toHaveBeenCalledWith({ status: 'loaded' });
});

it('passes null client outside StripeClientProvider', () => {
  const { UNSAFE_getByType } = render(
    <PaymentMethodMessagingElement configuration={CONFIG} />
  );
  expect(UNSAFE_getByType(ReactNative.View).props.client).toBeNull();
});

it('forwards resolveClientArgs from StripeClientProvider as the native client prop', async () => {
  const client = createStripeClient({
    publishableKey: 'pk_test_pmme_call',
    stripeAccountId: 'acct_pmme',
  });
  const { UNSAFE_getByType } = render(
    <StripeClientProvider client={client}>
      <PaymentMethodMessagingElement configuration={CONFIG} />
    </StripeClientProvider>
  );

  await waitFor(() => {
    expect(UNSAFE_getByType(ReactNative.View).props.client).toEqual({
      publishableKey: 'pk_test_pmme_call',
      stripeAccountId: 'acct_pmme',
    });
  });
});
