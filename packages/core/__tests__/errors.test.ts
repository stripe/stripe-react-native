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

  it('copies nested payload fields after unwrapping a native { error } envelope', () => {
    const envelope = {
      error: {
        code: 'Failed',
        message: 'Your card was declined',
        localizedMessage: 'Shown to the customer',
        declineCode: 'do_not_honor',
        stripeErrorCode: 'card_declined',
        type: 'card_error',
        nativeErrorCode: 'com.stripe.lib:50',
      },
    };
    const error = stripeErrorFromNative(envelope) as FailedError;
    expect(error).toBeInstanceOf(FailedError);
    expect(error).not.toBe(envelope);
    expect(fields(error)).toEqual({
      name: 'FailedError',
      code: 'Failed',
      message: 'Your card was declined',
      localizedMessage: 'Shown to the customer',
      declineCode: 'do_not_honor',
      stripeErrorCode: 'card_declined',
      type: 'card_error',
    });
    expect(error.nativeErrorCode).toBe('com.stripe.lib:50');
    expect(error.cause).toBe(envelope);
  });

  it('unwraps a double-nested { error } envelope only one level', () => {
    const envelope = {
      error: {
        error: {
          code: 'Failed',
          message: 'Your card was declined',
          localizedMessage: 'Shown to the customer',
          declineCode: 'do_not_honor',
          stripeErrorCode: 'card_declined',
          type: 'card_error',
          nativeErrorCode: 'com.stripe.lib:50',
        },
      },
    };
    const error = stripeErrorFromNative(envelope) as UnknownError;
    expect(error).toBeInstanceOf(UnknownError);
    expect(error).not.toBeInstanceOf(FailedError);
    expect(error.message).toBe(MESSAGES.Unknown);
    expect(error.cause).toBe(envelope);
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

  it('maps a record without code and an empty record to Unknown', () => {
    const missingCode = { declineCode: 'do_not_honor' };
    const missingCodeError = stripeErrorFromNative(missingCode) as UnknownError;
    expect(missingCodeError).toBeInstanceOf(UnknownError);
    expect(fields(missingCodeError)).toEqual(
      expect.objectContaining({
        name: 'UnknownError',
        code: 'Unknown',
        message: MESSAGES.Unknown,
      })
    );
    expect(missingCodeError.declineCode).toBe('do_not_honor');
    expect(missingCodeError.cause).toBe(missingCode);

    const empty = {};
    const emptyError = stripeErrorFromNative(empty) as UnknownError;
    expect(emptyError).toBeInstanceOf(UnknownError);
    expect(fields(emptyError)).toEqual(
      expect.objectContaining({
        name: 'UnknownError',
        code: 'Unknown',
        message: MESSAGES.Unknown,
      })
    );
    expect(emptyError.cause).toBe(empty);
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
    const nullEnvelope = { error: null };
    const nullError = stripeErrorFromNative(nullEnvelope) as FailedError;
    expect(nullError).toBeInstanceOf(FailedError);
    expect(fields(nullError)).toEqual(
      expect.objectContaining({
        name: 'FailedError',
        code: 'Failed',
        message: MESSAGES.Failed,
      })
    );
    expect(nullError.cause).toBeNull();
  });

  it('maps a nested undefined error field to Failed', () => {
    const undefinedEnvelope = { error: undefined };
    const undefinedError = stripeErrorFromNative(
      undefinedEnvelope
    ) as FailedError;
    expect(undefinedError).toBeInstanceOf(FailedError);
    expect(fields(undefinedError)).toEqual(
      expect.objectContaining({
        name: 'FailedError',
        code: 'Failed',
        message: MESSAGES.Failed,
      })
    );
    expect(undefinedError.cause).toBeUndefined();
  });

  it('maps thrown Error values, strings, and other values to Failed', () => {
    const thrown = new Error('native down');
    const thrownError = stripeErrorFromNative(thrown) as FailedError;
    expect(thrownError).toBeInstanceOf(FailedError);
    expect(fields(thrownError)).toEqual(
      expect.objectContaining({
        code: 'Failed',
        message: 'native down',
        stripeErrorCode: undefined,
      })
    );
    expect(thrownError.cause).toBe(thrown);
    const emptyThrown = new Error('');
    const emptyThrownError = stripeErrorFromNative(emptyThrown) as FailedError;
    expect(emptyThrownError).toBeInstanceOf(FailedError);
    expect(fields(emptyThrownError)).toEqual(
      expect.objectContaining({
        code: 'Failed',
        message: MESSAGES.Failed,
      })
    );
    expect(emptyThrownError.cause).toBe(emptyThrown);
    const stringError = stripeErrorFromNative('bridge down') as FailedError;
    expect(stringError).toBeInstanceOf(FailedError);
    expect(fields(stringError)).toEqual(
      expect.objectContaining({
        code: 'Failed',
        message: 'bridge down',
      })
    );
    expect(stringError.cause).toBe('bridge down');
    const emptyStringError = stripeErrorFromNative('') as FailedError;
    expect(emptyStringError).toBeInstanceOf(FailedError);
    expect(fields(emptyStringError)).toEqual(
      expect.objectContaining({ message: MESSAGES.Failed })
    );
    expect(emptyStringError.cause).toBe('');
    const undefinedError = stripeErrorFromNative(undefined) as FailedError;
    expect(undefinedError).toBeInstanceOf(FailedError);
    expect(fields(undefinedError)).toEqual(
      expect.objectContaining({ message: MESSAGES.Failed })
    );
    expect(undefinedError.cause).toBeUndefined();
    const nullError = stripeErrorFromNative(null) as FailedError;
    expect(nullError).toBeInstanceOf(FailedError);
    expect(fields(nullError)).toEqual(
      expect.objectContaining({
        code: 'Failed',
        message: MESSAGES.Failed,
      })
    );
    expect(nullError.cause).toBeNull();
    const arrayValue = ['Canceled'];
    const arrayError = stripeErrorFromNative(arrayValue) as FailedError;
    expect(arrayError).toBeInstanceOf(FailedError);
    expect(fields(arrayError)).toEqual(
      expect.objectContaining({
        code: 'Failed',
        message: MESSAGES.Failed,
      })
    );
    expect(arrayError.cause).toBe(arrayValue);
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
    expect(web).not.toBeInstanceOf(StripeError);
  });

  it('keeps stripeErrorCode from a rejected Error userInfo', () => {
    const rejected = new Error('card declined');
    Object.assign(rejected, {
      code: 'Failed',
      userInfo: {
        stripeErrorCode: 'card_declined',
        localizedMessage: 'Shown to the customer',
      },
    });
    const error = stripeErrorFromNative(rejected);
    expect(error).toBeInstanceOf(FailedError);
    expect(fields(error)).toEqual({
      name: 'FailedError',
      code: 'Failed',
      message: 'card declined',
      localizedMessage: 'Shown to the customer',
      declineCode: undefined,
      stripeErrorCode: 'card_declined',
      type: undefined,
    });
  });

  it('lets fields on a rejected Error override the same fields on userInfo', () => {
    const rejected = new Error('card declined');
    Object.assign(rejected, {
      code: 'Failed',
      localizedMessage: 'From the Error',
      userInfo: {
        localizedMessage: 'From userInfo',
      },
    });
    const error = stripeErrorFromNative(rejected);
    expect(error).toBeInstanceOf(FailedError);
    expect(fields(error)).toEqual({
      name: 'FailedError',
      code: 'Failed',
      message: 'card declined',
      localizedMessage: 'From the Error',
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
    const record = {
      code: 'Failed',
      message: 'native failed',
      nativeErrorCode: 'com.stripe.lib:50',
    };
    const error = stripeErrorFromNative(record) as FailedError;
    expect(error).toBeInstanceOf(FailedError);
    expect(error.nativeErrorCode).toBe('com.stripe.lib:50');
    expect(error.cause).toBe(record);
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

describe('StripeError', () => {
  it('constructs StripeError with and without details', () => {
    const bare = new StripeError('Failed', 'plain failure');
    expect(bare).toBeInstanceOf(StripeError);
    expect(bare).toBeInstanceOf(Error);
    expect(bare.name).toBe('StripeError');
    expect(bare.code).toBe('Failed');
    expect(bare.message).toBe('plain failure');
    expect(bare.localizedMessage).toBeUndefined();
    expect(bare.declineCode).toBeUndefined();
    expect(bare.stripeErrorCode).toBeUndefined();
    expect(bare.type).toBeUndefined();
    expect(bare.nativeErrorCode).toBeUndefined();
    expect(bare.cause).toBeUndefined();

    const cause = { requestId: 'req_123' };
    const detailed = new StripeError('Canceled', 'stopped', {
      localizedMessage: 'Shown to the customer',
      declineCode: 'do_not_honor',
      stripeErrorCode: 'card_declined',
      type: 'card_error',
      nativeErrorCode: 'com.stripe.lib:50',
      cause,
    });
    expect(detailed.name).toBe('StripeError');
    expect(detailed.code).toBe('Canceled');
    expect(detailed.message).toBe('stopped');
    expect(detailed.localizedMessage).toBe('Shown to the customer');
    expect(detailed.declineCode).toBe('do_not_honor');
    expect(detailed.stripeErrorCode).toBe('card_declined');
    expect(detailed.type).toBe('card_error');
    expect(detailed.nativeErrorCode).toBe('com.stripe.lib:50');
    expect(detailed.cause).toBe(cause);
  });
});

describe('StripeWebUnsupportedError', () => {
  it('is outside the StripeError hierarchy', () => {
    const web = new StripeWebUnsupportedError('createRadarSession');
    expect(web).toBeInstanceOf(Error);
    expect(web).toBeInstanceOf(StripeWebUnsupportedError);
    expect(web).not.toBeInstanceOf(StripeError);
    expect(web.name).toBe('StripeWebUnsupportedError');
    expect(web.code).toBe('WebUnsupported');
  });
});

describe('StripeErrorPayload', () => {
  it('keeps the native payload as data and maps those fields onto the class', () => {
    const payload: StripeErrorPayload = {
      code: 'Failed',
      message: 'card declined',
      localizedMessage: 'Card was declined',
      declineCode: null,
      stripeErrorCode: 'card_declined',
      type: 'card_error',
    };

    expect(payload).not.toBeInstanceOf(StripeError);
    expect(fields(stripeErrorFromNative(payload))).toEqual({
      name: 'FailedError',
      code: 'Failed',
      message: 'card declined',
      localizedMessage: 'Card was declined',
      declineCode: undefined,
      stripeErrorCode: 'card_declined',
      type: 'card_error',
    });
  });
});
