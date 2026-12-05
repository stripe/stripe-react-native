import React from 'react';
import {
  AccessibilityProps,
  requireNativeComponent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import type { AuBECSDebitFormComponent } from './types/cardEntry';

const NativeAuBECSDebitForm = requireNativeComponent<{
  companyName: string;
  formStyle?: AuBECSDebitFormComponent.Styles;
  onCompleteAction: (value: {
    nativeEvent: AuBECSDebitFormComponent.FormDetails;
  }) => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}>('AuBECSDebitForm');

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
