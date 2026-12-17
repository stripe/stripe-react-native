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

const STRIPE_ERROR_MESSAGES: Record<StripeErrorCode, string> = {
  Canceled: 'The operation was canceled',
  Failed: 'The operation failed',
  Timeout: 'The operation timed out',
  Unknown: 'The operation failed for an unknown reason',
};

const API_ERROR_TYPES = new Set<string>([
  'api_connection_error',
  'api_error',
  'authentication_error',
  'card_error',
  'idempotency_error',
  'invalid_request_error',
  'rate_limit_error',
]);

function isStripeErrorCode(value: string): value is StripeErrorCode {
  return (
    value === 'Canceled' ||
    value === 'Failed' ||
    value === 'Timeout' ||
    value === 'Unknown'
  );
}

function isStripeApiErrorType(value: string): value is StripeApiErrorType {
  return API_ERROR_TYPES.has(value);
}

function nonEmpty(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length === 0) {
    return undefined;
  }
  return value;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return undefined;
  }
  return value as Record<string, unknown>;
}

export class StripeError extends Error {
  readonly localizedMessage?: string;
  readonly declineCode?: string;
  readonly stripeErrorCode?: string;
  readonly type?: StripeApiErrorType;
  readonly nativeErrorCode?: string;
  readonly cause?: unknown;

  constructor(
    readonly code: StripeErrorCode,
    message: string,
    details: StripeErrorDetails = {}
  ) {
    super(message);
    this.name = 'StripeError';
    this.localizedMessage = details.localizedMessage;
    this.declineCode = details.declineCode;
    this.stripeErrorCode = details.stripeErrorCode;
    this.type = details.type;
    this.nativeErrorCode = details.nativeErrorCode;
    this.cause = details.cause;
  }
}

export class CanceledError extends StripeError {
  constructor(message: string, details?: StripeErrorDetails) {
    super('Canceled', message, details);
    this.name = 'CanceledError';
  }
}

export class FailedError extends StripeError {
  constructor(message: string, details?: StripeErrorDetails) {
    super('Failed', message, details);
    this.name = 'FailedError';
  }
}

export class TimeoutError extends StripeError {
  constructor(message: string, details?: StripeErrorDetails) {
    super('Timeout', message, details);
    this.name = 'TimeoutError';
  }
}

export class UnknownError extends StripeError {
  constructor(message: string, details?: StripeErrorDetails) {
    super('Unknown', message, details);
    this.name = 'UnknownError';
  }
}

export class StripeWebUnsupportedError extends Error {
  readonly code = 'WebUnsupported' as const;

  constructor(method: string) {
    super(
      `@stripe/react-native-core: ${method} is not supported on web. The Stripe React Native SDK supports iOS and Android only.`
    );
    this.name = 'StripeWebUnsupportedError';
  }
}

function detailsFrom(record: Record<string, unknown>): StripeErrorDetails {
  const details: StripeErrorDetails = {};
  const localizedMessage = nonEmpty(record.localizedMessage);
  if (localizedMessage !== undefined) {
    details.localizedMessage = localizedMessage;
  }
  const declineCode = nonEmpty(record.declineCode);
  if (declineCode !== undefined) {
    details.declineCode = declineCode;
  }
  const stripeErrorCode = nonEmpty(record.stripeErrorCode);
  if (stripeErrorCode !== undefined) {
    details.stripeErrorCode = stripeErrorCode;
  }
  const type = nonEmpty(record.type);
  if (type !== undefined && isStripeApiErrorType(type)) {
    details.type = type;
  }
  const nativeErrorCode = nonEmpty(record.nativeErrorCode);
  if (nativeErrorCode !== undefined) {
    details.nativeErrorCode = nativeErrorCode;
  }
  return details;
}

function fromFields(
  record: Record<string, unknown>,
  cause?: unknown
): StripeError {
  const codeText = nonEmpty(record.code);
  const code =
    codeText !== undefined && isStripeErrorCode(codeText)
      ? codeText
      : 'Unknown';
  const message =
    nonEmpty(record.message) ??
    nonEmpty(record.localizedMessage) ??
    STRIPE_ERROR_MESSAGES[code];
  const details = detailsFrom(record);
  details.cause = cause;
  switch (code) {
    case 'Canceled':
      return new CanceledError(message, details);
    case 'Failed':
      return new FailedError(message, details);
    case 'Timeout':
      return new TimeoutError(message, details);
    case 'Unknown':
      return new UnknownError(message, details);
  }
}

export function stripeErrorFromNative(
  value: unknown
): StripeError | StripeWebUnsupportedError {
  if (value instanceof StripeWebUnsupportedError) {
    return value;
  }
  if (value instanceof StripeError) {
    return value;
  }
  if (value instanceof Error) {
    const userInfo = asRecord((value as { userInfo?: unknown }).userInfo);
    const details: StripeErrorDetails = {
      ...(userInfo ? detailsFrom(userInfo) : {}),
      ...detailsFrom(value as unknown as Record<string, unknown>),
      cause: value,
    };
    return new FailedError(
      nonEmpty(value.message) ?? STRIPE_ERROR_MESSAGES.Failed,
      details
    );
  }

  const record = asRecord(value);
  if (record && Object.prototype.hasOwnProperty.call(record, 'error')) {
    const nested = asRecord(record.error);
    if (nested) {
      return fromFields(nested, value);
    }
    return stripeErrorFromNative(record.error);
  }
  if (record) {
    return fromFields(record, value);
  }
  if (typeof value === 'string' && value.length > 0) {
    return new FailedError(value, { cause: value });
  }
  return new FailedError(STRIPE_ERROR_MESSAGES.Failed, { cause: value });
}
