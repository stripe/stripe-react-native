import React from 'react';
import { AccessibilityProps, StyleProp, ViewStyle } from 'react-native';
import NativeAuBECSDebitForm from './specs/NativeAuBECSDebitForm';
import type * as AuBECSDebitFormComponent from './types/auBecsDebitForm';

/**
 *  BECS Debit Form Component Props
 */
export interface AuBECSDebitFormProps extends AccessibilityProps {
  companyName: string;
  onComplete(value: AuBECSDebitFormComponent.FormDetails): void;
  formStyle?: AuBECSDebitFormComponent.Styles;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 *  BECS Debit form component
 *
 * Collects Australian BECS debit details. `onComplete` reports the account
 * number, BSB, email, and name the user entered. After the form is complete,
 * call `createPaymentMethod` or `confirmPayment` with
 * `paymentMethodType: 'AuBecsDebit'` and pass the `onComplete` value as
 * `paymentMethodData.formDetails`.
 * `AuBECSDebitForm` takes no `client` prop, because it makes no network request.
 * It has no ref methods.
 *
 * @example
 * ```ts
 *  <AuBECSDebitForm
 *    companyName="Example Company Inc."
 *    onComplete={value => onComplete(value)}
 *    style={{ width: '100%', height: 500 }}
 *  />
 * ```
 * @param __namedParameters AuBECSDebitFormProps
 * @returns JSX.Element
 * @category ReactComponents
 */
export function AuBECSDebitForm({
  onComplete,
  companyName,
  formStyle,
  ...props
}: AuBECSDebitFormProps) {
  return (
    <NativeAuBECSDebitForm
      onCompleteAction={(value) => onComplete(value.nativeEvent)}
      companyName={companyName}
      formStyle={{ ...formStyle }}
      {...props}
    />
  );
}
