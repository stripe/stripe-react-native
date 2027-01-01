import type { RecurringCartSummaryItem } from './platformPayCart';

export enum ButtonType {
  /** A button with the Apple Pay or Google Pay logo only, useful when an additional call to action isn't needed. */
  Default = 0,
  /** A button useful for product purchases. */
  Buy = 1,
  /** A button useful for booking trips, flights, or other experiences. */
  Book = 6,
  /** A button useful for purchase experiences that include other payment buttons that start with “Check out”. */
  Checkout = 5,
  /** A button used by approved nonprofit organization that lets people make donations. */
  Donate = 4,
  /** A button useful for placing orders for such as like meals or flowers. */
  Order = 11,
  /** A button useful for purchasing a subscription such as a gym membership or meal-kit delivery service. */
  Subscribe = 7,
  /** iOS only. A button useful for prompting the user to set up a card. */
  SetUp = 2,
  /** iOS only. A button useful for paying bills or invoices. */
  InStore = 3,
  /** iOS only. A button useful for adding money to a card, account, or payment system.*/
  Reload = 8,
  /** iOS only. A button useful for adding money to a card, account, or payment system. */
  AddMoney = 9,
  /** iOS only. A button useful for adding money to a card, account, or payment system. */
  TopUp = 10,
  /** iOS only. A button useful for renting items such as cars or scooters. */
  Rent = 12,
  /** iOS only. A button useful supporting people give money to projects, causes, organizations, and other entities.*/
  Support = 13,
  /** iOS only. A button useful to help people contribute money to projects, causes, organizations, and other entities. */
  Contribute = 14,
  /** iOS only. A button useful useful for letting people tip for goods or services. */
  Tip = 15,
  /** iOS only. A button useful for general purchases. */
  Continue = 16,
  /** Android only. A button useful for general payments. */
  Pay = 1000,
  /** Android only. The Google Pay payment button without the additional text. */
  GooglePayMark = 1001,
}

export enum PaymentRequestType {
  Recurring = 'Recurring',
  AutomaticReload = 'AutomaticReload',
  MultiMerchant = 'MultiMerchant',
}

/** Use this for a recurring payment, typically a subscription. */
export type RecurringPaymentRequest = {
  type: PaymentRequestType.Recurring;
  /** A description that you provide of the recurring payment and that Apple Pay displays to the user in the sheet. */
  description: string;
  /** A URL to a web page where the user can update or delete the payment method for the recurring payment. */
  managementUrl: string;
  /** The regular billing cycle for the payment, including start and end dates, an interval, and an interval count. */
  billing: RecurringCartSummaryItem;
  /** Same as the billing property, but use this if the purchase has a trial period. */
  trialBilling?: RecurringCartSummaryItem;
  /** A localized billing agreement that the sheet displays to the user before the user authorizes the payment. */
  billingAgreement?: string;
  /** A URL you provide to receive life-cycle notifications from the Apple Pay servers about the Apple Pay merchant token for the recurring payment.
   * For more information about handling merchant token life-cycle notifications, see Receiving and handling merchant token notifications.
   */
  tokenNotificationURL?: string;
};

/** Use this for an automatic reload or refill payment, such as a store card top-up. */
export type AutomaticReloadPaymentRequest = {
  type: PaymentRequestType.AutomaticReload;
  /** A description that you provide of the recurring payment and that Apple Pay displays to the user in the sheet. */
  description: string;
  /** A URL to a web page where the user can update or delete the payment method for the recurring payment. */
  managementUrl: string;
  /** A short, localized description of the item. */
  label: string;
  /** This is the amount that is automatically applied to the account when the account balance drops below the threshold amount. */
  reloadAmount: string;
  /** The balance an account reaches before you apply the automatic reload amount. */
  thresholdAmount: string;
  /** A localized billing agreement that the sheet displays to the user before the user authorizes the payment. */
  billingAgreement?: string;
  /** A URL you provide to receive life-cycle notifications from the Apple Pay servers about the Apple Pay merchant token for the recurring payment.
   * For more information about handling merchant token life-cycle notifications, see Receiving and handling merchant token notifications.
   */
  tokenNotificationURL?: string;
};

/** Use this to indicate payments for multiple merchants. */
export type MultiMerchantRequest = {
  type: PaymentRequestType.MultiMerchant;
  merchants: Array<{
    /** The Apple Pay merchant identifier. */
    merchantIdentifier: string;
    /** An external identifier for the merchant. */
    externalIdentifier: string;
    /** The merchant’s display name that the Apple Pay server associates with the payment token. */
    merchantName: string;
    /** The merchant’s top-level domain that the Apple Pay server associates with the payment token. */
    merchantDomain?: string;
    /** The amount to authorize for the payment token. */
    amount: string;
  }>;
};
