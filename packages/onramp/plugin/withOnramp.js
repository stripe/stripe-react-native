const { createRunOncePlugin } = require('@expo/config-plugins');
const pkg = require('../package.json');

const withOnrampPlugin = (config) => config;

module.exports = createRunOncePlugin(withOnrampPlugin, pkg.name, pkg.version);
module.exports.withOnrampPlugin = withOnrampPlugin;
