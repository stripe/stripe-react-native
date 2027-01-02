const { createRunOncePlugin } = require('@expo/config-plugins');
const pkg = require('../package.json');

const withConnectPlugin = (config) => config;

module.exports = createRunOncePlugin(withConnectPlugin, pkg.name, pkg.version);
module.exports.withConnectPlugin = withConnectPlugin;
