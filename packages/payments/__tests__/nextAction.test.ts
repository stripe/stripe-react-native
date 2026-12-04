import { PaymentIntent } from '../src';

describe('NextAction', () => {
  it('accepts a konbini voucher next action', () => {
    const action: PaymentIntent.NextAction = {
      type: 'konbiniVoucher',
      voucherURL: 'https://payments.stripe.com/konbini/voucher',
    };

    expect(action.type).toBe('konbiniVoucher');
  });
});
