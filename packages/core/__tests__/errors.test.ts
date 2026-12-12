import fs from 'fs';
import path from 'path';
import {
  CanceledError,
  FailedError,
  StripeError,
  stripeErrorFromNative,
  StripeWebUnsupportedError,
  TimeoutError,
  UnknownError,
  type StripeErrorPayload,
} from '../src';

const clientMismatchEnvelope = JSON.parse(
  fs.readFileSync(
    path.join(
      __dirname,
      '../../bridge-contracts/envelopes/client-mismatch-error.json'
    ),
    'utf8'
  )
) as {
  mismatch: {
    error: {
      message: string;
      localizedMessage: string;
    };
  };
  notInitialized: {
    error: {
      message: string;
      localizedMessage: string;
    };
  };
};

const MESSAGES = {
  Canceled: 'The operation was canceled',
  Failed: 'The operation failed',
  Timeout: 'The operation timed out',
  Unknown: 'The operation failed for an unknown reason',
} as const;

function fields(error: unknown) {
  const stripeError = error as StripeError;
  return {
    name: stripeError.name,
    code: stripeError.code,
    message: stripeError.message,
    localizedMessage: stripeError.localizedMessage,
    declineCode: stripeError.declineCode,
    stripeErrorCode: stripeError.stripeErrorCode,
    type: stripeError.type,
  };
}

describe('stripeErrorFromNative', () => {
  it.each([
    ['Canceled', CanceledError],
    ['Failed', FailedError],
    ['Timeout', TimeoutError],
    ['Unknown', UnknownError],
  ] as const)(
    'maps a native %s failure to that subclass',
    (code, ErrorClass) => {
      const error = stripeErrorFromNative({
        code,
        message: `${code} from native`,
        localizedMessage: `${code} local`,
        declineCode: 'do_not_honor',
        stripeErrorCode: 'card_declined',
        type: 'card_error',
      });
      expect(error).toBeInstanceOf(ErrorClass);
      expect(error).toBeInstanceOf(StripeError);
      expect(fields(error)).toEqual({
        name: ErrorClass.name,
        code,
        message: `${code} from native`,
        localizedMessage: `${code} local`,
        declineCode: 'do_not_honor',
        stripeErrorCode: 'card_declined',
        type: 'card_error',
      });
    }
  );

  it('unwraps one native { error } envelope', () => {
    const envelope = {
      error: { code: 'Timeout', message: 'The payment has timed out.' },
    };
    const error = stripeErrorFromNative(envelope);
    expect(error).toBeInstanceOf(TimeoutError);
    expect(error).not.toBe(envelope);
    expect(fields(error)).toEqual({
      name: 'TimeoutError',
      code: 'Timeout',
      message: 'The payment has timed out.',
      localizedMessage: undefined,
      declineCode: undefined,
      stripeErrorCode: undefined,
      type: undefined,
    });
  });

  it('uses one message per code when the native message is missing', () => {
    expect(
      fields(stripeErrorFromNative({ code: 'Canceled', message: null }))
    ).toEqual(
      expect.objectContaining({
        name: 'CanceledError',
        code: 'Canceled',
        message: MESSAGES.Canceled,
      })
    );
    expect(
      fields(
        stripeErrorFromNative({
          code: 'Failed',
          message: '',
          localizedMessage: '',
        })
      )
    ).toEqual(
      expect.objectContaining({
        code: 'Failed',
        message: MESSAGES.Failed,
        localizedMessage: undefined,
      })
    );
    expect(fields(stripeErrorFromNative({ code: 'Timeout' }))).toEqual(
      expect.objectContaining({
        code: 'Timeout',
        message: MESSAGES.Timeout,
      })
    );
    expect(
      fields(stripeErrorFromNative({ code: 'Unknown', message: null }))
    ).toEqual(
      expect.objectContaining({
        code: 'Unknown',
        message: MESSAGES.Unknown,
      })
    );
  });

  it('uses localizedMessage when message is missing and keeps a present message', () => {
    expect(
      fields(
        stripeErrorFromNative({
          code: 'Failed',
          message: '',
          localizedMessage: 'Shown to the customer',
        })
      )
    ).toEqual(
      expect.objectContaining({
        code: 'Failed',
        message: 'Shown to the customer',
        localizedMessage: 'Shown to the customer',
      })
    );
    expect(
      fields(
        stripeErrorFromNative({
          code: 'Failed',
          message: 'API message',
          localizedMessage: 'Shown to the customer',
        })
      ).message
    ).toBe('API message');
  });

  it('maps an unrecognized native code to Unknown and drops an unknown type', () => {
    expect(
      fields(
        stripeErrorFromNative({
          code: 'card_error',
          message: 'Your card was declined',
          type: 'not_a_stripe_type',
          declineCode: '',
          stripeErrorCode: '',
        })
      )
    ).toEqual({
      name: 'UnknownError',
      code: 'Unknown',
      message: 'Your card was declined',
      localizedMessage: undefined,
      declineCode: undefined,
      stripeErrorCode: undefined,
      type: undefined,
    });
  });

  it('maps a nested non-object error and a null error field', () => {
    expect(fields(stripeErrorFromNative({ error: 'radar down' }))).toEqual(
      expect.objectContaining({
        name: 'FailedError',
        code: 'Failed',
        message: 'radar down',
      })
    );
    expect(fields(stripeErrorFromNative({ error: null }))).toEqual(
      expect.objectContaining({
        name: 'UnknownError',
        code: 'Unknown',
        message: MESSAGES.Unknown,
      })
    );
  });

  it('maps thrown Error values, strings, and other values to Failed', () => {
    expect(fields(stripeErrorFromNative(new Error('native down')))).toEqual(
      expect.objectContaining({
        code: 'Failed',
        message: 'native down',
        stripeErrorCode: undefined,
      })
    );
    expect(fields(stripeErrorFromNative(new Error('')))).toEqual(
      expect.objectContaining({
        code: 'Failed',
        message: MESSAGES.Failed,
      })
    );
    expect(fields(stripeErrorFromNative('bridge down'))).toEqual(
      expect.objectContaining({
        code: 'Failed',
        message: 'bridge down',
      })
    );
    expect(fields(stripeErrorFromNative(''))).toEqual(
      expect.objectContaining({ message: MESSAGES.Failed })
    );
    expect(fields(stripeErrorFromNative(undefined))).toEqual(
      expect.objectContaining({ message: MESSAGES.Failed })
    );
    expect(fields(stripeErrorFromNative(null))).toEqual(
      expect.objectContaining({
        code: 'Failed',
        message: MESSAGES.Failed,
      })
    );
    expect(fields(stripeErrorFromNative(['Canceled']))).toEqual(
      expect.objectContaining({
        code: 'Failed',
        message: MESSAGES.Failed,
      })
    );
  });

  it('returns an existing StripeError or web error unchanged', () => {
    const timeout = new TimeoutError('slow', {
      type: 'api_connection_error',
    });
    expect(stripeErrorFromNative(timeout)).toBe(timeout);
    expect(timeout.type).toBe('api_connection_error');
    const web = new StripeWebUnsupportedError('createRadarSession');
    expect(stripeErrorFromNative(web)).toBe(web);
    expect(web.code).toBe('WebUnsupported');
    expect(web.message).toBe(
      '@stripe/react-native-core: createRadarSession is not supported on web. The Stripe React Native SDK supports iOS and Android only.'
    );
  });

  it('keeps stripeErrorCode from a rejected Error userInfo', () => {
    const rejected = new Error(
      'Checkout on Android can only use the installed Stripe client.'
    );
    Object.assign(rejected, {
      code: 'Failed',
      userInfo: {
        stripeErrorCode: 'client_mismatch',
        localizedMessage: 'Shown to the customer',
      },
    });
    const error = stripeErrorFromNative(rejected);
    expect(error).toBeInstanceOf(FailedError);
    expect(fields(error)).toEqual({
      name: 'FailedError',
      code: 'Failed',
      message: 'Checkout on Android can only use the installed Stripe client.',
      localizedMessage: 'Shown to the customer',
      declineCode: undefined,
      stripeErrorCode: 'client_mismatch',
      type: undefined,
    });
  });

  it('maps a native client mismatch to Failed and keeps its stripeErrorCode', () => {
    const message =
      "Checkout on Android can only use the installed Stripe client. This call's client is pk_test_…9876 (stripeAccountId: none). The installed client is pk_test_…1234 (stripeAccountId: none). Use the root StripeClientProvider client for this call.";
    const error = stripeErrorFromNative({
      code: 'Failed',
      message,
      stripeErrorCode: 'client_mismatch',
    });
    expect(error).toBeInstanceOf(FailedError);
    expect(fields(error)).toEqual({
      name: 'FailedError',
      code: 'Failed',
      message,
      localizedMessage: undefined,
      declineCode: undefined,
      stripeErrorCode: 'client_mismatch',
      type: undefined,
    });
  });

  it('normalizes the shared client_mismatch envelope null fields from either platform', () => {
    const mismatch = stripeErrorFromNative({
      error: clientMismatchEnvelope.mismatch.error,
    });
    expect(mismatch).toBeInstanceOf(FailedError);
    expect(fields(mismatch)).toEqual({
      name: 'FailedError',
      code: 'Failed',
      message: clientMismatchEnvelope.mismatch.error.message,
      localizedMessage: clientMismatchEnvelope.mismatch.error.localizedMessage,
      declineCode: undefined,
      stripeErrorCode: 'client_mismatch',
      type: undefined,
    });

    const notInitialized = stripeErrorFromNative({
      error: clientMismatchEnvelope.notInitialized.error,
    });
    expect(notInitialized).toBeInstanceOf(FailedError);
    expect(fields(notInitialized)).toEqual({
      name: 'FailedError',
      code: 'Failed',
      message: clientMismatchEnvelope.notInitialized.error.message,
      localizedMessage:
        clientMismatchEnvelope.notInitialized.error.localizedMessage,
      declineCode: undefined,
      stripeErrorCode: undefined,
      type: undefined,
    });
  });

  it('keeps every Stripe API error type', () => {
    const types = [
      'api_connection_error',
      'api_error',
      'authentication_error',
      'card_error',
      'idempotency_error',
      'invalid_request_error',
      'rate_limit_error',
    ] as const;
    for (const type of types) {
      expect(
        fields(stripeErrorFromNative({ code: 'Failed', message: type, type }))
          .type
      ).toBe(type);
    }
  });

  it('keeps nativeErrorCode', () => {
    const error = stripeErrorFromNative({
      code: 'Failed',
      message: 'native failed',
      nativeErrorCode: 'com.stripe.lib:50',
    }) as FailedError;
    expect(error).toBeInstanceOf(FailedError);
    expect(error.nativeErrorCode).toBe('com.stripe.lib:50');
  });

  it('sets cause to the native value', () => {
    const envelope = {
      error: {
        code: 'Failed',
        message: 'with cause',
        nativeErrorCode: 'java.lang.IllegalStateException',
      },
    };
    const error = stripeErrorFromNative(envelope) as FailedError;
    expect(error.cause).toBe(envelope);
    expect(error.nativeErrorCode).toBe('java.lang.IllegalStateException');
  });
});

describe('StripeErrorPayload', () => {
  it('keeps the native payload as data and maps those fields onto the class', () => {
    const payload: StripeErrorPayload = {
      code: 'Failed',
      message: 'card declined',
      localizedMessage: 'Card was declined',
      declineCode: 'do_not_honor',
      stripeErrorCode: 'card_declined',
      type: 'card_error',
    };

    expect(payload).not.toBeInstanceOf(StripeError);
    expect(fields(stripeErrorFromNative(payload))).toEqual({
      name: 'FailedError',
      code: 'Failed',
      message: 'card declined',
      localizedMessage: 'Card was declined',
      declineCode: 'do_not_honor',
      stripeErrorCode: 'card_declined',
      type: 'card_error',
    });
  });

  it('keeps a financial connections stripe error code, decline code, and type', () => {
    const error = stripeErrorFromNative({
      error: {
        code: 'Failed',
        message: 'The amounts provided do not match.',
        localizedMessage: 'The amounts provided do not match.',
        declineCode: 'amount_mismatch',
        stripeErrorCode:
          'payment_intent_microdeposit_verification_amounts_mismatch',
        type: 'invalid_request_error',
      },
    });
    expect(fields(error)).toEqual({
      name: 'FailedError',
      code: 'Failed',
      message: 'The amounts provided do not match.',
      localizedMessage: 'The amounts provided do not match.',
      declineCode: 'amount_mismatch',
      stripeErrorCode:
        'payment_intent_microdeposit_verification_amounts_mismatch',
      type: 'invalid_request_error',
    });
  });
});
