import type { Address } from './common';

export type TokenCardBrand =
  | 'AmericanExpress'
  | 'DinersClub'
  | 'Discover'
  | 'JCB'
  | 'MasterCard'
  | 'UnionPay'
  | 'Visa'
  | 'Unknown';

export type TokenType =
  | 'Account'
  | 'BankAccount'
  | 'Card'
  | 'CvcUpdate'
  | 'Person'
  | 'Pii';

export type BankAcccountHolderType = 'Company' | 'Individual';

export interface TokenResult {
  id: string;
  created: string;
  type: TokenType;
  used: boolean;
  livemode: boolean;
  card?: {
    id: string;
    country: string;
    brand: TokenCardBrand;
    currency?: string;
    expMonth: number;
    expYear: number;
    last4: string;
    funding: 'Credit' | 'Debit' | 'Prepaid' | 'Unknown';
    address: Address;
    name?: string;
  };
  bankAccount?: {
    id: string;
    bankName: string | null;
    accountHolderName: string | null;
    accountHolderType: BankAcccountHolderType | null;
    currency: string | null;
    country: string | null;
    routingNumber: string | null;
    status:
      | 'Errored'
      | 'New'
      | 'Validated'
      | 'VerificationFailed'
      | 'Verified'
      | null;
    fingerprint: string | null;
    last4: string | null;
  };
}

export type TokenCreateParams =
  | {
      type: 'Card';
      address?: Address;
      name?: string;
      currency?: string;
    }
  | {
      type: 'BankAccount';
      accountHolderName?: string;
      accountHolderType?: BankAcccountHolderType;
      accountNumber: string;
      country: string;
      currency: string;
      routingNumber?: string;
    }
  | {
      type: 'Pii';
      personalId: string;
    };

export namespace Token {
  export type Result = TokenResult;
  export type CreateParams = TokenCreateParams;
}
