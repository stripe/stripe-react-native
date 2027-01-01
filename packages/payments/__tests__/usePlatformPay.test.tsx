import { TurboModuleRegistry } from 'react-native';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import {
  createStripeClient,
  useStripeClient,
  type StripeClient,
} from '@stripe/react-native-core';
import { PaymentSheet } from '@stripe/stripe-react-native';
import { PlatformPay, usePlatformPay } from '../src';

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
const getEnforcing = TurboModuleRegistry.getEnforcing.bind(TurboModuleRegistry);

const native = {
  isPlatformPaySupported: jest.fn(),
  presentPlatformPay: jest.fn(),
  createPlatformPayPaymentMethod: jest.fn(),
  confirmPayment: jest.fn(),
  dismissPlatformPay: jest.fn(),
  openApplePaySetup: jest.fn(),
  onPlatformPayConfirmHandlerCallback: () => ({ remove() {} }),
  onPlatformPayShippingContactSelected: () => ({ remove() {} }),
  onPlatformPayShippingMethodSelected: () => ({ remove() {} }),
  onPlatformPayCouponCodeEntered: () => ({ remove() {} }),
  onPlatformPayOrderTracking: () => ({ remove() {} }),
};

function client(): StripeClient {
  return createStripeClient({ publishableKey: 'pk_hook_platform_pay' });
}

const getConfiguration = async () => ({
  intent: {
    mode: {
      type: 'payment' as const,
      amount: 1099,
      currencyCode: 'USD',
      captureMethod: 'Automatic' as PaymentSheet.CaptureMethod,
    },
    onConfirm: async () => ({ clientSecret: 'pi_secret' }),
  },
  applePay: {
    merchantCountryCode: 'US',
    currencyCode: 'USD',
    cartItems: [
      {
        label: 'Example, Inc.',
        amount: '10.99',
        paymentType: PlatformPay.PaymentType.Immediate as const,
      },
    ],
  },
  googlePay: {
    testEnv: true,
    merchantCountryCode: 'US',
    currencyCode: 'USD',
  },
});

beforeEach(() => {
  contextClient.mockReset();
  contextClient.mockReturnValue(null);
  native.isPlatformPaySupported.mockReset();
  native.presentPlatformPay.mockReset();
  native.isPlatformPaySupported.mockResolvedValue(true);
  native.presentPlatformPay.mockResolvedValue({});
  native.dismissPlatformPay.mockResolvedValue(true);
  native.openApplePaySetup.mockResolvedValue(undefined);
  jest.spyOn(TurboModuleRegistry, 'getEnforcing').mockImplementation(((
    name: string
  ) => {
    if (name === 'StripePayments') {
      return native;
    }
    return getEnforcing(name);
  }) as typeof TurboModuleRegistry.getEnforcing);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('usePlatformPay', () => {
  it('loads, reports support, and presents', async () => {
    const stripe = client();
    contextClient.mockReturnValue(stripe);
    const { result } = renderHook(() => usePlatformPay({ getConfiguration }));
    expect(result.current.status).toBe('loading');
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current.status).toBe('ready');
    expect(result.current.supported).toBe(true);
    await act(async () => {
      await expect(result.current.present()).resolves.toEqual({
        status: 'completed',
      });
    });
  });

  it('stays idle when disabled and errors without a client', async () => {
    const { result, rerender } = renderHook(
      (props: { enabled?: boolean }) =>
        usePlatformPay({ getConfiguration, enabled: props.enabled }),
      { initialProps: { enabled: false } }
    );
    expect(result.current.status).toBe('idle');
    rerender({ enabled: true });
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.status).toBe('error');
    expect(result.current.error?.message).toContain('StripeClient');
  });

  it('returns failed when present is called before ready', async () => {
    const { result } = renderHook(() =>
      usePlatformPay({ getConfiguration, enabled: false })
    );
    await expect(result.current.present()).resolves.toMatchObject({
      status: 'failed',
    });
    await expect(result.current.reload()).rejects.toMatchObject({
      message: 'Platform Pay is disabled.',
    });
    await expect(result.current.dismiss()).rejects.toMatchObject({
      message: 'Platform Pay is not ready.',
    });
    await expect(result.current.openSetup()).rejects.toMatchObject({
      message: 'Platform Pay is not ready.',
    });
  });

  it('dismisses and opens setup when ready', async () => {
    const stripe = client();
    contextClient.mockReturnValue(stripe);
    const { result } = renderHook(() => usePlatformPay({ getConfiguration }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => {
      await result.current.dismiss();
      await result.current.openSetup();
    });
    expect(native.dismissPlatformPay).not.toHaveBeenCalled();
    expect(native.openApplePaySetup).toHaveBeenCalled();
  });

  it('reports a failed load', async () => {
    const stripe = client();
    contextClient.mockReturnValue(stripe);
    const { result } = renderHook(() =>
      usePlatformPay({
        getConfiguration: async () => {
          throw new Error('no config');
        },
      })
    );
    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(result.current.error?.message).toContain('no config');
  });

  it('treats a support check failure as unsupported', async () => {
    const stripe = client();
    contextClient.mockReturnValue(stripe);
    native.isPlatformPaySupported.mockRejectedValue(new Error('no wallet'));
    const { result } = renderHook(() => usePlatformPay({ getConfiguration }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await waitFor(() => expect(result.current.supported).toBe(false));
  });
});
