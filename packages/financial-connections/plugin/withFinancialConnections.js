const { createRunOncePlugin } = require('@expo/config-plugins');
const pkg = require('../package.json');

// Placeholder: returns the config unchanged. It exists so an app that lists
// this package in `plugins` keeps building.
function withFinancialConnectionsPlugin(config) {
  return config;
}

module.exports = createRunOncePlugin(
  withFinancialConnectionsPlugin,
  pkg.name,
  pkg.version
);
module.exports.withFinancialConnectionsPlugin = withFinancialConnectionsPlugin;
