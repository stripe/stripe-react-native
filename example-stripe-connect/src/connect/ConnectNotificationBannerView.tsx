import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  LayoutAnimation,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { ConnectNotificationBanner } from '../../../src/connect/NotificationBanner';
import ConnectScreen from '../screens/ConnectScreen';
import { useSettings } from '../contexts/SettingsContext';
import { APPEARANCE_PRESETS } from '../constants/appearancePresets';
import {
  createAPIClient,
  type AccountRequirementsResponse,
} from '../api/StripeConnectAPI';

const ACTIVITIES = [
  {
    title: 'Jordan Lee',
    detail: 'Payment · Today, 9:41 AM',
    amount: '+$84.00',
  },
  {
    title: 'Bank account ••6789',
    detail: 'Payout · Yesterday',
    amount: '−$3,000.00',
  },
  { title: 'Sam Park', detail: 'Payment · Yesterday', amount: '+$126.50' },
  { title: 'Alex Kim', detail: 'Refund · Nov 20', amount: '−$24.50' },
  { title: 'Riley Chen', detail: 'Payment · Nov 19', amount: '+$310.00' },
];

const BANNER_ANIMATION_MILLIS = 300;

export default function ConnectNotificationBannerView() {
  return (
    <ConnectScreen>
      <NotificationBannerContent />
    </ConnectScreen>
  );
}

/**
 * A sample home screen with the notification banner above the app's own content, which is placeholder data.
 * The screen takes its colors, font, and corner radius from the selected appearance, so the banner blends in.
 * Debug details under the banner tell testers what it should show for the account.
 */
function NotificationBannerContent() {
  const [showBanner, setShowBanner] = useState(true);
  const [hasBannerContent, setHasBannerContent] = useState(false);
  const [bannerHeight, setBannerHeight] = useState(0);
  const [notifications, setNotifications] = useState<{
    total: number;
    actionRequired: number;
  } | null>(null);
  const style = useSampleScreenStyle();
  // Fades in as it expands
  const bannerOpacity = useRef(new Animated.Value(0)).current;

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      style={{ backgroundColor: style.background }}
      contentContainerStyle={styles.container}
    >
      {showBanner && (
        <Animated.View style={{ opacity: bannerOpacity }}>
          <ConnectNotificationBanner
            onContentHeightChange={({ height }) => {
              LayoutAnimation.configureNext({
                duration: BANNER_ANIMATION_MILLIS,
                update: { type: LayoutAnimation.Types.easeInEaseOut },
              });
              Animated.timing(bannerOpacity, {
                toValue: height > 0 ? 1 : 0,
                duration: BANNER_ANIMATION_MILLIS,
                useNativeDriver: true,
              }).start();
              setHasBannerContent(height > 0);
              setBannerHeight(height);
            }}
            onNotificationsChange={setNotifications}
            onLoadError={() => {
              setShowBanner(false);
              Alert.alert('Error loading the notification banner');
            }}
          />
        </Animated.View>
      )}
      {/* No gap while the banner has nothing to show */}
      <View style={hasBannerContent ? styles.bannerGap : undefined} />
      <BannerDebugPanel
        bannerHeight={bannerHeight}
        notifications={notifications}
      />
      <PlaceholderDivider color={style.secondaryText.color} />
      <View style={[styles.card, style.card]}>
        <Text style={[styles.caption, style.secondaryText]}>
          Available balance
        </Text>
        <Text style={[styles.balance, style.text]}>$12,480.55</Text>
        <Text style={[styles.caption, style.secondaryText]}>
          Next payout of $3,210.00 on Dec 2
        </Text>
      </View>
      <Text style={[styles.sectionHeader, style.text]}>Recent activity</Text>
      <View style={[styles.card, styles.activityCard, style.card]}>
        {ACTIVITIES.map((activity, index) => (
          <View
            key={activity.title}
            style={[
              styles.activityRow,
              index > 0 && [styles.separator, { borderTopColor: style.border }],
            ]}
          >
            <View style={styles.activityText}>
              <Text style={[styles.body, style.text]}>{activity.title}</Text>
              <Text style={[styles.caption, style.secondaryText]}>
                {activity.detail}
              </Text>
            </View>
            <Text style={[styles.body, styles.amount, style.text]}>
              {activity.amount}
            </Text>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

type RequirementsState =
  | { status: 'loading' }
  | { status: 'loaded'; requirements: AccountRequirementsResponse }
  | { status: 'failed'; message: string };

/** Tells testers what the banner should show for the account, and how tall it is. Tap to expand. */
function BannerDebugPanel({
  bannerHeight,
  notifications,
}: {
  bannerHeight: number;
  notifications: { total: number; actionRequired: number } | null;
}) {
  const { selectedMerchant, backendUrl } = useSettings();
  const [state, setState] = useState<RequirementsState>({ status: 'loading' });
  const [isExpanded, setIsExpanded] = useState(false);
  const merchantId = selectedMerchant?.merchant_id;

  useEffect(() => {
    if (!merchantId) {
      return;
    }
    let isCurrent = true;
    setState({ status: 'loading' });
    createAPIClient(backendUrl)
      .accountRequirements(merchantId)
      .then((requirements) => {
        if (isCurrent) setState({ status: 'loaded', requirements });
      })
      .catch((error) => {
        if (isCurrent) {
          setState({
            status: 'failed',
            message: error?.message ?? 'Unknown error',
          });
        }
      });
    return () => {
      isCurrent = false;
    };
  }, [merchantId, backendUrl]);

  let expected = 'Loading…';
  let requirementsText = 'Loading…';
  let disabledReason: string | null = null;
  if (state.status === 'loaded') {
    const { requirements } = state;
    expected = expectedBanner(requirements);
    requirementsText = `${requirements.currently_due.length} due · ${requirements.past_due.length} past due · ${requirements.pending_verification.length} pending`;
    disabledReason = requirements.disabled_reason;
  } else if (state.status === 'failed') {
    expected = 'Unknown';
    requirementsText = `Couldn't load (${state.message})`;
  }

  return (
    <View style={styles.debugPanel}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Debug info"
        onPress={() => {
          LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
          setIsExpanded(!isExpanded);
        }}
        style={styles.debugHeader}
      >
        <Text style={styles.debugText}>🐞</Text>
        <Text style={[styles.debugText, styles.debugTitle]}>Debug info</Text>
        <Text
          numberOfLines={1}
          style={[
            styles.debugText,
            styles.debugSummary,
            isExpanded && styles.hidden,
          ]}
        >
          {expected}
        </Text>
        <Text style={[styles.debugText, isExpanded && styles.chevronExpanded]}>
          ▾
        </Text>
      </Pressable>
      {isExpanded && (
        <View style={styles.debugDetails}>
          <DebugRow title="Expected banner" value={expected} />
          <DebugRow title="Requirements" value={requirementsText} />
          {disabledReason && (
            <DebugRow title="Disabled" value={disabledReason} />
          )}
          <DebugRow
            title="Notifications"
            value={
              notifications
                ? `${notifications.total} total · ${notifications.actionRequired} action required`
                : 'Not reported yet'
            }
          />
          <DebugRow
            title="Banner height"
            value={`${Math.round(bannerHeight)} pt`}
          />
        </View>
      )}
    </View>
  );
}

function DebugRow({ title, value }: { title: string; value: string }) {
  return (
    <View style={styles.debugRow}>
      <Text style={styles.debugText}>{title}</Text>
      <Text style={[styles.debugText, styles.debugValue]}>{value}</Text>
    </View>
  );
}

/**
 * What the notification banner should show, judging by the requirements. Risk interventions aren't
 * requirements, so an account with only an intervention still expects no banner here.
 */
function expectedBanner(requirements: AccountRequirementsResponse): string {
  const tasks = (count: number) => (count === 1 ? '1 task' : `${count} tasks`);
  if (requirements.disabled_reason) {
    return `Banner: account disabled (${requirements.disabled_reason})`;
  }
  if (requirements.past_due.length > 0) {
    return `Banner: ${tasks(requirements.currently_due.length)}, ${requirements.past_due.length} past due`;
  }
  if (requirements.currently_due.length > 0) {
    return `Banner: ${tasks(requirements.currently_due.length)}`;
  }
  if (requirements.pending_verification.length > 0) {
    return 'Banner: information in review';
  }
  return 'No banner expected';
}

/** A dashed line with a caption, where the placeholder app content starts */
function PlaceholderDivider({ color }: { color: string }) {
  return (
    <View style={styles.divider}>
      <DashedLine color={color} />
      <Text style={[styles.dividerCaption, { color }]}>
        Placeholder app content below
      </Text>
      <DashedLine color={color} />
    </View>
  );
}

function DashedLine({ color }: { color: string }) {
  // A dashed border only draws on all four sides, so clip it to its top edge
  return (
    <View style={styles.dashedLineClip}>
      <View style={[styles.dashedLine, { borderColor: color }]} />
    </View>
  );
}

/** The appearance values the placeholder content uses, with the same defaults as the components */
function useSampleScreenStyle() {
  const { appearancePreset } = useSettings();
  return useMemo(() => {
    const variables = APPEARANCE_PRESETS[appearancePreset] || {};
    const border = variables.colorBorder || '#D6D9DE';
    const fontFamily = variables.fontFamily;
    return {
      background: variables.colorBackground || '#FFFFFF',
      border,
      card: {
        borderColor: border,
        borderRadius: parseFloat(variables.borderRadius || '6px'),
      },
      text: { color: variables.colorText || '#354052', fontFamily },
      secondaryText: {
        color: variables.colorSecondaryText || '#6B7380',
        fontFamily,
      },
    };
  }, [appearancePreset]);
}

const styles = StyleSheet.create({
  container: {
    padding: 16,
    paddingBottom: 24,
  },
  bannerGap: {
    height: 16,
  },
  debugPanel: {
    backgroundColor: 'rgba(255, 204, 0, 0.12)',
    borderColor: 'rgba(255, 204, 0, 0.45)',
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
  },
  debugHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  debugText: {
    fontSize: 13,
    color: '#6B7380',
  },
  debugTitle: {
    fontWeight: '600',
  },
  debugSummary: {
    flex: 1,
    marginLeft: 6,
    textAlign: 'right',
  },
  hidden: {
    opacity: 0,
  },
  chevronExpanded: {
    transform: [{ rotate: '180deg' }],
  },
  debugDetails: {
    marginTop: 10,
    gap: 8,
  },
  debugRow: {
    flexDirection: 'row',
    gap: 12,
  },
  debugValue: {
    flex: 1,
    textAlign: 'right',
    color: '#1A1F36',
    fontWeight: '500',
  },
  divider: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginVertical: 16,
  },
  dividerCaption: {
    fontSize: 12,
  },
  dashedLineClip: {
    flex: 1,
    height: 1,
    overflow: 'hidden',
  },
  dashedLine: {
    height: 2,
    borderWidth: 1,
    borderStyle: 'dashed',
  },
  card: {
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 16,
    gap: 4,
  },
  activityCard: {
    paddingVertical: 4,
    gap: 0,
  },
  sectionHeader: {
    fontSize: 17,
    fontWeight: '600',
    marginTop: 24,
    marginBottom: 8,
  },
  balance: {
    fontSize: 32,
    fontWeight: '700',
  },
  caption: {
    fontSize: 13,
  },
  body: {
    fontSize: 16,
  },
  amount: {
    fontWeight: '600',
  },
  activityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
  },
  separator: {
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  activityText: {
    flex: 1,
    gap: 2,
  },
});
