import { useLocalSearchParams } from 'expo-router';
import { NativeTabs } from 'expo-router/native-tabs';

const COMPONENT_LABELS: Record<string, string> = {
  onboarding: 'Onboarding',
  payments: 'Payments',
  payouts: 'Payouts',
};

export default function TabLayout() {
  const params = useLocalSearchParams<{ component?: string }>();
  const component = params.component || 'onboarding';
  const label = COMPONENT_LABELS[component] || 'Component';

  return (
    <NativeTabs>
      <NativeTabs.Trigger name="[component]">
        <NativeTabs.Trigger.Label>{label}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="star" />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
