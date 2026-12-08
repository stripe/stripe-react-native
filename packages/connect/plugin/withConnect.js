const { createRunOncePlugin } = require('@expo/config-plugins');
const pkg = require('../package.json');

function withConnectPlugin(config) {
  return config;
}

module.exports = createRunOncePlugin(withConnectPlugin, pkg.name, pkg.version);
module.exports.withConnectPlugin = withConnectPlugin;
