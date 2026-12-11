import type { StripeErrorPayload } from '@stripe/react-native-core';
import type { CheckoutNativeResult } from '../src/checkout/types';
import type { LinkControllerInitResult } from '../src/link/types';
import type { PresentPaymentSheetNativeResult } from '../src/paymentSheet';
import type {
  ConfirmPaymentResult,
  CreateTokenResult,
  CustomerSheetNativeResult,
  OpenApplePaySetupResult,
} from '../src/types/nativeSpec';
import type { ConfirmPaymentResult as PlatformPayConfirmPaymentResult } from '../src/types/platformPay';
import { Status } from '../src/types/paymentIntent';
import type { TokenCreateParams } from '../src/types/token';

function presentOutcome(result: PresentPaymentSheetNativeResult): {
  didCancel: boolean;
  label: string | null;
  errorCode: string | null;
} {
  return {
    didCancel: result.didCancel === true,
    label: result.paymentOption?.label ?? null,
    errorCode: result.error?.code ?? null,
  };
}

function checkoutStatus(result: CheckoutNativeResult): string {
  return result.status;
}

function customerSheetErrorCode(
  result: CustomerSheetNativeResult
): StripeErrorPayload<'Failed' | 'Canceled'>['code'] | null {
  return result.error?.code ?? null;
}

function confirmPaymentOutcome(result: ConfirmPaymentResult): {
  paymentIntentId: string | null;
  errorCode: string | null;
} {
  if (result.error) {
    return { paymentIntentId: null, errorCode: result.error.code };
  }
  return {
    paymentIntentId: result.paymentIntent?.id ?? null,
    errorCode: null,
  };
}

function linkInitErrorCode(result: LinkControllerInitResult): string | null {
  return result.error?.code ?? null;
}

function platformPayOutcome(result: PlatformPayConfirmPaymentResult): {
  paymentIntentId: string | null;
  errorCode: string | null;
} {
  if (result.paymentIntent == null || result.error) {
    return {
      paymentIntentId: null,
      errorCode: result.error?.code ?? null,
    };
  }
  return { paymentIntentId: result.paymentIntent.id, errorCode: null };
}

function tokenOutcome(result: CreateTokenResult): {
  tokenId: string | null;
  errorCode: string | null;
} {
  if (result.error) {
    return { tokenId: null, errorCode: result.error.code };
  }
  return { tokenId: result.token?.id ?? null, errorCode: null };
}

function applePaySetupFailed(result: OpenApplePaySetupResult): boolean {
  return result.error?.code === 'Failed';
}

function tokenKind(params: TokenCreateParams): string {
  return params.type;
}

describe('native spec payloads', () => {
  it('reads cancel and the selected option from the present result', () => {
    expect(
      presentOutcome({
        didCancel: true,
        paymentOption: { label: 'Visa', image: 'card' },
      })
    ).toEqual({ didCancel: true, label: 'Visa', errorCode: null });
  });

  it('reads a timeout from the present result', () => {
    expect(
      presentOutcome({
        error: { code: 'Timeout', message: 'Timed out' },
      })
    ).toEqual({ didCancel: false, label: null, errorCode: 'Timeout' });
  });

  it('reads native checkout completion as completed', () => {
    const completed: CheckoutNativeResult = {
      status: 'completed',
      paymentStatus: 'paid',
    };
    expect(checkoutStatus(completed)).toBe('completed');
  });

  it('reads a customer sheet cancel code', () => {
    expect(
      customerSheetErrorCode({
        error: { code: 'Canceled', message: 'Closed' },
      })
    ).toBe('Canceled');
  });

  it('reads a confirmed payment intent id', () => {
    expect(
      confirmPaymentOutcome({
        paymentIntent: {
          id: 'pi_123',
          amount: 100,
          created: '1',
          currency: 'usd',
          status: Status.Succeeded,
          description: null,
          receiptEmail: null,
          canceledAt: null,
          clientSecret: 'secret',
          livemode: false,
          paymentMethodId: 'pm_123',
          paymentMethod: null,
          captureMethod: 'Automatic',
          confirmationMethod: 'Automatic',
          lastPaymentError: null,
          shipping: null,
          nextAction: null,
        },
      })
    ).toEqual({ paymentIntentId: 'pi_123', errorCode: null });
  });

  it('reads a confirm failure code', () => {
    expect(
      confirmPaymentOutcome({
        error: { code: 'Failed', message: 'declined' },
      })
    ).toEqual({ paymentIntentId: null, errorCode: 'Failed' });
  });

  it('reads a link init failure code', () => {
    expect(
      linkInitErrorCode({
        error: { code: 'Canceled', message: 'Closed' },
      })
    ).toBe('Canceled');
  });

  it('reads a platform-pay failure code', () => {
    expect(
      platformPayOutcome({
        error: { code: 'Canceled', message: 'Closed' },
      })
    ).toEqual({ paymentIntentId: null, errorCode: 'Canceled' });
  });

  it('reads a created token id', () => {
    expect(
      tokenOutcome({
        token: {
          id: 'tok_123',
          created: '1',
          type: 'Card',
          used: false,
          livemode: false,
        },
      })
    ).toEqual({ tokenId: 'tok_123', errorCode: null });
  });

  it('reads an Apple Pay setup failure', () => {
    expect(
      applePaySetupFailed({
        error: { code: 'Failed', message: 'unavailable' },
      })
    ).toBe(true);
    expect(applePaySetupFailed({})).toBe(false);
  });

  it('reads the token kind passed to createToken', () => {
    expect(tokenKind({ type: 'Card', name: 'Ada' })).toBe('Card');
    expect(
      tokenKind({
        type: 'BankAccount',
        accountNumber: '000123456789',
        country: 'US',
        currency: 'usd',
      })
    ).toBe('BankAccount');
  });
});

// Native checkout does not use the JS succeeded status.
const succeededCheckout: CheckoutNativeResult = {
  // @ts-expect-error status is completed, canceled, or failed
  status: 'succeeded',
  paymentStatus: 'paid',
};

// Address and customer sheet failures are Failed or Canceled.
const timedOutSheet: StripeErrorPayload<'Failed' | 'Canceled'> = {
  // @ts-expect-error Timeout is not a sheet failure code
  code: 'Timeout',
  message: 'Timed out',
};

void succeededCheckout;
void timedOutSheet;
