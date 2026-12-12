const { createRunOncePlugin, withInfoPlist } = require('@expo/config-plugins');
const pkg = require('../package.json');

const CAMERA_USAGE_KEY = 'NSCameraUsageDescription';
const DEFAULT_CAMERA_PERMISSION =
  'This app uses the camera to take a picture of your identity documents';

// Identity document capture opens the camera, and iOS terminates an app that
// opens it without this key. An app's own value wins unless cameraPermission
// is set.
function setCameraUsageDescription(infoPlist, props = {}) {
  infoPlist[CAMERA_USAGE_KEY] =
    props.cameraPermission ||
    infoPlist[CAMERA_USAGE_KEY] ||
    DEFAULT_CAMERA_PERMISSION;
  return infoPlist;
}

const withOnrampPlugin = (config, props = {}) =>
  withInfoPlist(config, (infoPlistConfig) => {
    infoPlistConfig.modResults = setCameraUsageDescription(
      infoPlistConfig.modResults,
      props
    );
    return infoPlistConfig;
  });

module.exports = createRunOncePlugin(withOnrampPlugin, pkg.name, pkg.version);
module.exports.DEFAULT_CAMERA_PERMISSION = DEFAULT_CAMERA_PERMISSION;
module.exports.setCameraUsageDescription = setCameraUsageDescription;
module.exports.withOnrampPlugin = withOnrampPlugin;
