import { addListener } from '../events';
import NativeStripeSdk from '../specs/NativeStripeSdkModule';
import { useEmbeddedPaymentElement } from '../types/EmbeddedPaymentElement';
import { renderHook, waitFor } from '@testing-library/react-native';

jest.mock('../events', () => ({ addListener: jest.fn() }));
jest.mock('../specs/NativeStripeSdkModule', () => ({
  __esModule: true,
  default: {
    getConstants: jest.fn(() => ({})),
    createEmbeddedPaymentElement: jest.fn(),
  },
}));
jest.mock('@stripe/react-native-payments', () => ({
  NativeEmbeddedPaymentElement: {},
  NativeEmbeddedPaymentElementCommands: {},
}));

const native = jest.mocked(NativeStripeSdk);

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(addListener).mockImplementation(() => {
    return { remove: jest.fn() } as any;
  });
});

it('sets loadingError when createEmbeddedPaymentElement rejects', async () => {
  native.createEmbeddedPaymentElement.mockRejectedValue({
    message:
      'Only one Stripe sheet or Embedded Payment Element can be live at a time. Dismiss the open sheet or unmount the other EmbeddedPaymentElementView first.',
  });

  const { result } = renderHook(() =>
    useEmbeddedPaymentElement(
      { mode: { amount: 100, currencyCode: 'USD' } } as any,
      { merchantDisplayName: 'Test' }
    )
  );

  await waitFor(() =>
    expect(result.current.loadingError?.message).toBe(
      'Only one Stripe sheet or Embedded Payment Element can be live at a time. Dismiss the open sheet or unmount the other EmbeddedPaymentElementView first.'
    )
  );
  expect(result.current.embeddedPaymentElementView).toBeNull();
});
