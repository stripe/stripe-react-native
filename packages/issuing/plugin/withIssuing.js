const { createRunOncePlugin } = require('@expo/config-plugins');
const pkg = require('../package.json');

// Placeholder: Issuing needs no native config change yet, so this returns the
// config unchanged.
function withIssuingPlugin(config) {
  return config;
}

module.exports = createRunOncePlugin(withIssuingPlugin, pkg.name, pkg.version);
module.exports.withIssuingPlugin = withIssuingPlugin;
