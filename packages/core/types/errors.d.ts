export type StripeErrorCode = 'Canceled' | 'Failed' | 'Timeout' | 'Unknown';

export type StripeApiErrorType =
  | 'api_connection_error'
  | 'api_error'
  | 'authentication_error'
  | 'card_error'
  | 'idempotency_error'
  | 'invalid_request_error'
  | 'rate_limit_error';

export type StripeErrorDetails = {
  localizedMessage?: string;
  declineCode?: string;
  stripeErrorCode?: string;
  type?: StripeApiErrorType;
  nativeErrorCode?: string;
  cause?: unknown;
};

/** Plain native error object. Distinct from the `StripeError` class. */
export type StripeErrorPayload<Code extends string = StripeErrorCode> = {
  code: Code;
  message: string;
  localizedMessage?: string | null;
  declineCode?: string | null;
  stripeErrorCode?: string | null;
  type?: StripeApiErrorType | null;
};

export declare class StripeError extends Error {
  readonly code: StripeErrorCode;
  readonly localizedMessage?: string;
  readonly declineCode?: string;
  readonly stripeErrorCode?: string;
  readonly type?: StripeApiErrorType;
  readonly nativeErrorCode?: string;
  readonly cause?: unknown;
  constructor(
    code: StripeErrorCode,
    message: string,
    details?: StripeErrorDetails
  );
}

export declare class CanceledError extends StripeError {
  constructor(message: string, details?: StripeErrorDetails);
}

export declare class FailedError extends StripeError {
  constructor(message: string, details?: StripeErrorDetails);
}

export declare class TimeoutError extends StripeError {
  constructor(message: string, details?: StripeErrorDetails);
}

export declare class UnknownError extends StripeError {
  constructor(message: string, details?: StripeErrorDetails);
}

export declare class StripeWebUnsupportedError extends Error {
  readonly code: 'WebUnsupported';
  constructor(method: string);
}

export declare function stripeErrorFromNative(
  value: unknown
): StripeError | StripeWebUnsupportedError;
