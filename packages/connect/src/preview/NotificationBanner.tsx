import React, { useCallback, useMemo } from 'react';

import { EmbeddedComponent } from '../EmbeddedComponent';
import type { CollectionOptions, CommonComponentProps } from '../types';

/**
 * Preview notification banner. Not exported from the package entry.
 */
export function ConnectNotificationBanner({
  collectionOptions,
  onNotificationsChange,
  onContentHeightChange,
  onLoaderStart,
  onLoadError,
  onPageDidLoad,
  style,
}: {
  collectionOptions?: CollectionOptions;
  onNotificationsChange?: ({
    total,
    actionRequired,
  }: {
    total: number;
    actionRequired: number;
  }) => void;
  onContentHeightChange?: ({ height }: { height: number }) => void;
} & CommonComponentProps) {
  const componentProps = useMemo(() => {
    return {
      setCollectionOptions: collectionOptions,
    };
  }, [collectionOptions]);

  const callbacks = useMemo(() => {
    return {
      onNotificationsChange: onNotificationsChange
        ? (value?: unknown) => {
            onNotificationsChange(
              value as { total: number; actionRequired: number }
            );
          }
        : undefined,
    };
  }, [onNotificationsChange]);

  const handleContentHeightChange = useCallback(
    (height: number) => onContentHeightChange?.({ height }),
    [onContentHeightChange]
  );

  return (
    <EmbeddedComponent
      component="notification-banner"
      inline
      componentProps={componentProps}
      callbacks={callbacks}
      onContentHeightChange={handleContentHeightChange}
      onLoaderStart={onLoaderStart}
      onLoadError={onLoadError}
      onPageDidLoad={onPageDidLoad}
      style={style}
    />
  );
}
