import React from 'react';
import { AccessibilityProps } from 'react-native';
import NativeAuBECSDebitForm from './native/NativeAuBECSDebitForm';
import type { AuBECSDebitFormComponent } from './types/cardEntry';

export type AuBECSDebitFormProps = AuBECSDebitFormComponent.Props &
  AccessibilityProps;

export function AuBECSDebitForm({
  onComplete,
  companyName,
  formStyle,
  ...props
}: AuBECSDebitFormProps) {
  return (
    <NativeAuBECSDebitForm
      {...props}
      onCompleteAction={(value) => onComplete(value.nativeEvent)}
      companyName={companyName}
      formStyle={{ ...formStyle }}
    />
  );
}
