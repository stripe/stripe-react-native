import React, { forwardRef } from 'react';
import {
  Pressable,
  Text,
  View,
  type ViewInstance,
  type ViewProps,
} from 'react-native';

export type NavigationBarProps = ViewProps & {
  title?: string;
  onCloseButtonPress?: () => void;
};

export const NavigationBar = forwardRef<ViewInstance, NavigationBarProps>(
  function ConnectNavigationBar({ title, onCloseButtonPress, ...rest }, ref) {
    return (
      <View ref={ref} {...rest}>
        {title != null ? <Text>{title}</Text> : null}
        {onCloseButtonPress ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close"
            onPress={onCloseButtonPress}
          >
            <Text>Close</Text>
          </Pressable>
        ) : null}
      </View>
    );
  }
);
NavigationBar.displayName = 'NavigationBar';
