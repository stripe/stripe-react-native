const { createRunOncePlugin } = require('@expo/config-plugins');

const pkg = require('../package.json');

// iOS receives the stripe-connect:// return through
// ASWebAuthenticationSession's callbackURLScheme, and the Android library
// manifest declares the interceptor activity, so the app config needs no change.
function withConnectPlugin(config) {
  return config;
}

module.exports = createRunOncePlugin(withConnectPlugin, pkg.name, pkg.version);
module.exports.withConnectPlugin = withConnectPlugin;
