import type { PaymentMethodMessagingElementAppearance as OldAppearance } from '../types/components/PaymentMethodMessagingElementComponent';
import type { PaymentMethodMessagingElementAppearance as NewAppearance } from '@stripe/react-native-payments';

type MutuallyAssignable<A, B> = [A] extends [B]
  ? [B] extends [A]
    ? true
    : false
  : false;

const messagingAppearance: MutuallyAssignable<OldAppearance, NewAppearance> =
  true;

describe('moved public types', () => {
  it('lets the two PaymentMethodMessagingElementAppearance declarations accept each other', () => {
    expect(messagingAppearance).toBe(true);
  });
});
