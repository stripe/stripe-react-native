import { PaymentIntent } from '../src';

type MutuallyAssignable<A, B> = [A] extends [B]
  ? [B] extends [A]
    ? true
    : false
  : false;

type NextActionFields = {
  verifyWithMicrodeposits: {
    type: 'verifyWithMicrodeposits';
    redirectUrl: string;
    microdepositType: string;
    arrivalDate: string;
  };
  urlRedirect: {
    type: 'urlRedirect';
    redirectUrl: string;
  };
  weChatRedirect: {
    type: 'weChatRedirect';
    redirectUrl: string;
  };
  alipayRedirect: {
    type: 'alipayRedirect';
    redirectUrl: string;
    nativeRedirectUrl: string;
  };
  boletoVoucher: {
    type: 'boletoVoucher';
    voucherURL: string;
  };
  konbiniVoucher: {
    type: 'konbiniVoucher';
    voucherURL: string;
  };
  multibanco: {
    type: 'multibanco';
    voucherURL: string;
    entity?: string;
    reference?: string;
    expiresAt?: number;
  };
  oxxoVoucher: {
    type: 'oxxoVoucher';
    expiration: number;
    voucherURL: string;
    voucherNumber: string;
  };
  swishRedirect: {
    type: 'swishRedirect';
    mobileAuthUrl: string;
  };
};

type VariantMatch = {
  [K in PaymentIntent.NextAction['type']]: MutuallyAssignable<
    Extract<PaymentIntent.NextAction, { type: K }>,
    NextActionFields[K]
  > extends true
    ? MutuallyAssignable<
        Required<Extract<PaymentIntent.NextAction, { type: K }>>,
        Required<NextActionFields[K]>
      >
    : false;
}[PaymentIntent.NextAction['type']];

const nextActionFieldsMatch: [VariantMatch] extends [true] ? true : false =
  true;
const nextActionKeysMatch: MutuallyAssignable<
  keyof NextActionFields,
  PaymentIntent.NextAction['type']
> = true;

describe('NextAction', () => {
  it('maps each next action type to its fields', () => {
    expect(nextActionFieldsMatch).toBe(true);
    expect(nextActionKeysMatch).toBe(true);
  });
});
