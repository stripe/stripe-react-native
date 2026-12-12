/** Theme options for colors used in our UI. */
export type UserInterfaceStyle = 'alwaysLight' | 'alwaysDark' | 'automatic';

/**
 * Evidence that the customer accepted your own consent text before Financial
 * Connections was presented. Stripe may still show its own consent pane in
 * addition to yours.
 */
export type PreCollectedConsent = {
  /** ID of the Financial Connections Consent object returned by your server. */
  consent: string;
  /**
   * Unix timestamp, in seconds, when the customer affirmatively accepted the
   * complete Stripe-issued consent text. Capture this once, at acceptance
   * time, and reuse the same value on retries instead of the time Financial
   * Connections is (re-)launched. `Date.now()` returns milliseconds, so
   * divide by 1000.
   */
  collectedAt: number;
};

export type FinancialConnectionsEvent = {
  /** The event's name. Represents the type of event that has occurred during the Financial Connections process. */
  name: FinancialConnectionsEventName;
  /** The Financial Connections Session that produced this event. */
  financialConnectionsSessionId: string;
  /** Event-associated metadata. Provides further detail related to the occurred event. */
  metadata: FinancialConnectionsEventMetadata;
};

export enum FinancialConnectionsEventName {
  /** Invoked when the sheet successfully opens. */
  Open = 'open',
  /** Invoked when the manual entry flow is initiated. */
  ManualEntryInitiated = 'manual_entry_initiated',
  /** Invoked when "Agree and continue" is selected on the consent pane. */
  ConsentAcquired = 'consent_acquired',
  /** Invoked when the search bar is selected, the user inputs search terms, and receives an API response. */
  SearchInitiated = 'search_initiated',
  /** Invoked when an institution is selected, either from featured institutions or search results. */
  InstitutionSelected = 'institution_selected',
  /** Invoked when the authorization is successfully completed. */
  InstitutionAuthorized = 'institution_authorized',
  /** Invoked when accounts are selected and "confirm" is selected. */
  AccountsSelected = 'accounts_selected',
  /** Invoked when the flow is completed and selected accounts are correctly connected to the payment instrument. */
  Success = 'success',
  /** Invoked when an error is encountered. Refer to error codes for more details. */
  Error = 'error',
  /** Invoked when the flow is cancelled, typically by the user pressing the "X" button. */
  Cancel = 'cancel',
  /** Invoked when the modal is launched in an external browser. After this event, no other events will be sent until the completion of the browser session. */
  FlowLaunchedInBrowser = 'flow_launched_in_browser',
}

export type FinancialConnectionsEventMetadata = {
  /** A Boolean value that indicates if the user completed the process through the manual entry flow. */
  manualEntry?: boolean;
  /** A String value containing the name of the institution that the user selected. */
  institutionName?: string;
  /** An ErrorCode value representing the type of error that occurred. */
  errorCode?: FinancialConnectionsEventErrorCode;
};

export enum FinancialConnectionsEventErrorCode {
  /** The system could not retrieve account numbers for selected accounts. */
  AccountNumbersUnavailable = 'account_numbers_unavailable',
  /** The system could not retrieve accounts for the selected institution. */
  AccountsUnavailable = 'accounts_unavailable',
  /** No eligible accounts were available for the selected institution. */
  NoEligibleAccounts = 'no_eligible_accounts',
  /** For payment flows, no debitable account was available at the selected institution. */
  NoDebitableAccount = 'no_debitable_account',
  /** Authorization with the selected institution has failed. */
  AuthorizationFailed = 'authorization_failed',
  /** The selected institution is down for expected maintenance. */
  InstitutionUnavailablePlanned = 'institution_unavailable_planned',
  /** The selected institution is unexpectedly down. */
  InstitutionUnavailableUnplanned = 'institution_unavailable_unplanned',
  /** A timeout occurred while communicating with our partner or downstream institutions. */
  InstitutionTimeout = 'institution_timeout',
  /** An unexpected error occurred, either in an API call or on the client-side. */
  UnexpectedError = 'unexpected_error',
  /** The client secret that powers the session has expired. */
  SessionExpired = 'session_expired',
  /** The hCaptcha challenge failed. */
  FailedBotDetection = 'failed_bot_detection',
  /** Android only. No web browser is installed on the user's device, so the authentication flow cannot be initiated. */
  WebBrowserUnavailable = 'web_browser_unavailable',
}

/**
 * The current status of the account. Either active, inactive, or
 * disconnected. Native reports `unparsable` for a status this SDK does not
 * recognize.
 */
export type AccountStatus =
  | 'active'
  | 'inactive'
  | 'disconnected'
  | 'unparsable';

/** Native reports `unparsable` for a category this SDK does not recognize. */
export type Category =
  | 'cash'
  | 'credit'
  | 'investment'
  | 'other'
  | 'unparsable';

/** Native reports `unparsable` for a type this SDK does not recognize. */
export type PaymentMethodType = 'usBankAccount' | 'link' | 'unparsable';

/** Native reports `unparsable` for a subcategory this SDK does not recognize. */
export type Subcategory =
  | 'checking'
  | 'creditCard'
  | 'lineOfCredit'
  | 'mortgage'
  | 'other'
  | 'savings'
  | 'unparsable';

/** Native reports `unparsable` for a permission this SDK does not recognize. */
export type Permission =
  | 'balances'
  | 'ownership'
  | 'paymentMethod'
  | 'transactions'
  | 'accountNumbers'
  | 'unparsable';

export type Balance = {
  /** The UNIX timestamp (in milliseconds) of time that the external institution calculated this balance. */
  asOf: number;
  /** The type of this balance, either cash or credit. */
  type: BalanceType;
  /** The funds available to the account holder. Typically this is the current balance less any holds.  Each key is a three-letter [ISO currency code](https://www.iso.org/iso-4217-currency-codes.html), in lowercase.  Each value is an integer amount. A positive amount indicates money owed to the account holder. A negative amount indicates money owed by the account holder. */
  cash: { available: Record<string, number> | null };
  /** The credit that has been used by the account holder.  Each key is a three-letter [ISO currency code](https://www.iso.org/iso-4217-currency-codes.html), in lowercase.  Each value is a integer amount. A positive amount indicates money owed to the account holder. A negative amount indicates money owed by the account holder. */
  credit: { used: Record<string, number> | null };
  /** The balances owed to (or by) the account holder.  Each key is a three-letter [ISO currency code](https://www.iso.org/iso-4217-currency-codes.html), in lowercase.  Each value is a integer amount. A positive amount indicates money owed to the account holder. A negative amount indicates money owed by the account holder. */
  current: Record<string, number>;
};

export type BalanceRefresh = {
  status: BalanceRefreshStatus;
  /** The UNIX timestamp (in milliseconds) of the time at which the last refresh attempt was initiated. */
  lastAttemptedAt: number;
};

/** Native reports `unparsable` for a type this SDK does not recognize. */
export type BalanceType = 'cash' | 'credit' | 'unparsable';

/**
 * Native reports `unparsable` for a status this SDK does not recognize.
 * Android reports `null` when the refresh has no status.
 */
export type BalanceRefreshStatus =
  | 'failed'
  | 'pending'
  | 'succeeded'
  | 'unparsable'
  | 'null';

export type Account = {
  /** A unique ID for this Financial Connections Account. */
  id: string;
  /** Has the value true if the object exists in live mode or the value false if the object exists in test mode. */
  livemode: boolean;
  displayName: string | null;
  /** The current status of the account. Either active, inactive, or disconnected. */
  status: AccountStatus;
  institutionName: string;
  last4: string | null;
  /** The UNIX timestamp (in milliseconds) of the date this account was created. */
  created: number;
  /** The balance of this account. */
  balance: Balance | null;
  /** The last balance refresh. Includes the timestamp and the status. */
  balanceRefresh: BalanceRefresh | null;
  /** The category of this account, either cash, credit, investment, or other. */
  category: Category;
  /** The subcategory of this account, either checking, creditCard, lineOfCredit, mortgage, savings, or other. */
  subcategory: Subcategory;
  /** Permissions requested for accounts collected during this session. */
  permissions: Permission[] | null;
  /** The supported payment method types for this account. */
  supportedPaymentMethodTypes: PaymentMethodType[];
};

export type Session = {
  /** A unique ID for this session. */
  id: string;
  /** The client secret for this session. */
  clientSecret: string;
  /** Has the value true if the object exists in live mode or the value false if the object exists in test mode. */
  livemode: boolean;
  /** The accounts that were collected as part of this Session. */
  accounts: Account[];
};

export type BankAccount = {
  /** A unique ID for this bank account. */
  id: string;
  /** The name of the associated bank. */
  bankName: string | null;
  /** The name of the person or business that owns the bank account. This field is required when attaching the bank account to a Customer object. */
  accountHolderName: string | null;
  /** The type of entity that holds the account. */
  accountHolderType: string | null;
  /** The currency the bank account is in. This must be a country/currency pairing that Stripe supports. */
  currency: string;
  /** The country in which the bank account is located. */
  country: string;
  routingNumber: string | null;
  fingerprint: string | null;
  last4: string;
  status: string;
};

export type BankAccountToken = {
  /** Bank account details. */
  bankAccount: BankAccount | null;
  /** Has the value true if the object exists in live mode or the value false if the object exists in test mode. */
  livemode: boolean;
  /** A unique ID for this token. */
  id: string | null;
  used: boolean;
  type: 'BankAccount';
  /** The UNIX timestamp (in milliseconds) of the date this token was created. */
  created: number | null;
};

export type CollectFinancialConnectionsAccountsParams = {
  /** iOS Only. Style options for colors in Financial Connections. By default, the bank account collector will automatically switch between light and dark mode compatible colors based on device settings. */
  style?: UserInterfaceStyle;
  /** An optional event listener to receive a `FinancialConnectionsEvent` for specific events during the process of a user connecting their financial accounts. */
  onEvent?: (event: FinancialConnectionsEvent) => void;
  /** Optional connected account ID to use for this Financial Connections session. Used for Stripe Connect embedded components. */
  connectedAccountId?: string;
  /**
   * Optional evidence that the customer accepted the text issued through a
   * Consent object.
   */
  preCollectedConsent?: PreCollectedConsent;
};

export type CollectBankAccountTokenParams =
  CollectFinancialConnectionsAccountsParams;

export type CollectFinancialConnectionsAccountsResult = {
  /** The updated Financial Connections Session object. */
  session: Session;
};

export type CollectBankAccountTokenResult = {
  /** The updated Financial Connections Session object. */
  session: Session;
  /** The Stripe token object associated with the bank account, or `null` when the iOS SDK completes without one. */
  token: BankAccountToken | null;
};

export type FinancialConnectionsAccountsSheetConfiguration =
  CollectFinancialConnectionsAccountsParams & {
    clientSecret: string;
  };

export type FinancialConnectionsTokenSheetConfiguration =
  FinancialConnectionsAccountsSheetConfiguration;

export type SheetStatus = 'idle' | 'loading' | 'ready' | 'presenting' | 'error';

type PaymentMethodResult = {
  id: string;
  [key: string]: unknown;
};

type NextAction =
  | {
      type: 'verifyWithMicrodeposits';
      redirectUrl: string;
      microdepositType: string;
      arrivalDate: string;
    }
  | {
      type: 'urlRedirect';
      redirectUrl: string;
    }
  | {
      type: string;
      [key: string]: unknown;
    };

export namespace PaymentIntent {
  export interface Result {
    id: string;
    amount: number;
    /** The UNIX timestamp (in milliseconds) of the date this PaymentIntent was created. */
    created: string | null;
    currency: string;
    status: string;
    description: string | null;
    receiptEmail: string | null;
    canceledAt: string | null;
    clientSecret: string;
    livemode: boolean;
    /** @deprecated Use paymentMethod.id instead. */
    paymentMethodId: string | null;
    paymentMethod: PaymentMethodResult | null;
    captureMethod: string | null;
    confirmationMethod: string | null;
    lastPaymentError: { code?: string; message?: string } | null;
    shipping: Record<string, unknown> | null;
    nextAction: NextAction | null;
  }
}

export namespace SetupIntent {
  export interface Result {
    id: string;
    clientSecret: string;
    lastSetupError: { code?: string; message?: string } | null;
    /** The UNIX timestamp (in milliseconds) of the date this Setup Intent was created. */
    created: string | null;
    livemode: boolean;
    /** @deprecated Use paymentMethod.id instead. */
    paymentMethodId: string | null;
    paymentMethod: PaymentMethodResult | null;
    status: string;
    paymentMethodTypes: string[];
    usage: string;
    description: string | null;
    nextAction: NextAction | null;
  }
}

export type CollectBankAccountParams = {
  paymentMethodType: 'USBankAccount';
  paymentMethodData: {
    billingDetails: {
      name: string;
      email?: string;
    };
  };
  /** iOS only. Style options for colors in Financial Connections. By default, the bank account collector will automatically switch between light and dark mode compatible colors based on device settings. */
  style?: UserInterfaceStyle;
  /** An optional event listener to receive a `FinancialConnectionsEvent` for specific events during the process of a user connecting their financial accounts. */
  onEvent?: (event: FinancialConnectionsEvent) => void;
  /**
   * Optional evidence that the customer accepted the text issued through a
   * Consent object.
   */
  preCollectedConsent?: PreCollectedConsent;
};

export type CollectBankAccountForPaymentConfiguration =
  CollectBankAccountParams & {
    clientSecret: string;
  };

export type CollectBankAccountForSetupConfiguration =
  CollectBankAccountForPaymentConfiguration;

export type VerifyMicrodepositsParams =
  | { amounts: number[]; descriptorCode?: undefined }
  | { amounts?: undefined; descriptorCode: string };

export type UseFinancialConnectionsAccountsSheetOptions = {
  client?: import('@stripe/react-native-core').StripeClient;
  enabled?: boolean;
  getConfiguration: () => Promise<FinancialConnectionsAccountsSheetConfiguration>;
};

export type UseFinancialConnectionsTokenSheetOptions = {
  client?: import('@stripe/react-native-core').StripeClient;
  enabled?: boolean;
  getConfiguration: () => Promise<FinancialConnectionsTokenSheetConfiguration>;
};

export type UseCollectBankAccountForPaymentOptions = {
  client?: import('@stripe/react-native-core').StripeClient;
  enabled?: boolean;
  getConfiguration: () => Promise<CollectBankAccountForPaymentConfiguration>;
};

export type UseCollectBankAccountForSetupOptions = {
  client?: import('@stripe/react-native-core').StripeClient;
  enabled?: boolean;
  getConfiguration: () => Promise<CollectBankAccountForSetupConfiguration>;
};
