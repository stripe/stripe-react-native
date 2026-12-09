import type {
  CustomerAdapter,
  CustomerPaymentOption,
} from '@stripe/stripe-react-native';
import {
  attachPaymentMethod,
  detachPaymentMethod,
  listPaymentMethods,
} from '../api/backend';

// Mocks a database. In your app, save each customer's selection on your server.
const savedPaymentOptions = new Map<string, CustomerPaymentOption | null>();

export class ExampleCustomerAdapter implements CustomerAdapter {
  customerId: string;

  constructor(customerId: string) {
    this.customerId = customerId;
  }

  async fetchPaymentMethods(): Promise<object[]> {
    console.log('--> CustomerAdapter: fetchPaymentMethods');
    return await listPaymentMethods(this.customerId);
  }

  async attachPaymentMethod(paymentMethodId: string) {
    console.log('--> CustomerAdapter: attachPaymentMethod');
    return await attachPaymentMethod(paymentMethodId, this.customerId);
  }

  async detachPaymentMethod(paymentMethodId: string) {
    console.log('--> CustomerAdapter: detachPaymentMethod');
    return await detachPaymentMethod(paymentMethodId);
  }

  async setSelectedPaymentOption(paymentOption: CustomerPaymentOption | null) {
    console.log('--> CustomerAdapter: setSelectedPaymentOption');
    savedPaymentOptions.set(this.customerId, paymentOption);
  }

  async fetchSelectedPaymentOption() {
    console.log('--> CustomerAdapter: fetchSelectedPaymentOption');
    return savedPaymentOptions.get(this.customerId) ?? null;
  }
}
