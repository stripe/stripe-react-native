import React, { forwardRef } from 'react';
import { type ViewInstance, type ViewProps } from 'react-native';

import NativeNavigationBar from './specs/NativeNavigationBar';

export type NavigationBarProps = ViewProps & {
  title?: string;
  onCloseButtonPress?: () => void;
};

export const NavigationBar = forwardRef<ViewInstance, NavigationBarProps>(
  function ConnectNavigationBar({ title, onCloseButtonPress, ...rest }, ref) {
    return (
      <NativeNavigationBar
        {...rest}
        ref={ref}
        title={title}
        onCloseButtonPress={onCloseButtonPress}
      />
    );
  }
);
NavigationBar.displayName = 'NavigationBar';
