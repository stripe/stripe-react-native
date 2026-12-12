import type { ConfigPlugin, InfoPlist } from '@expo/config-plugins';

export type OnrampPluginProps = {
  /** iOS `NSCameraUsageDescription`. Replaces the app's own value when set. */
  cameraPermission?: string;
};

export const DEFAULT_CAMERA_PERMISSION: string;

export function setCameraUsageDescription(
  infoPlist: InfoPlist,
  props?: OnrampPluginProps
): InfoPlist;

export const withOnrampPlugin: ConfigPlugin<OnrampPluginProps | void>;

declare const onrampPlugin: ConfigPlugin<OnrampPluginProps | void>;
export default onrampPlugin;
