export interface BillingDetails {
  email?: string;
  phone?: string;
  name?: string;
  address?: Address;
}

export interface Address {
  city?: string;
  country?: string;
  line1?: string;
  line2?: string;
  postalCode?: string;
  state?: string;
}

export type AddressDetails = {
  name?: string;
  address?: Address;
  phone?: string;
  isCheckboxSelected?: boolean;
};

export interface FormDetails {
  accountNumber: string;
  bsbNumber: string;
  email: string;
  name: string;
}

export type BankAcccountHolderType = 'Company' | 'Individual';

export type BankAcccountType = 'Checking' | 'Savings';
