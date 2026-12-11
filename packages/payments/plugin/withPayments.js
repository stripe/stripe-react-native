const {
  AndroidConfig,
  createRunOncePlugin,
  withAndroidManifest,
  withEntitlementsPlist,
} = require('@expo/config-plugins');
const pkg = require('../package.json');

const {
  addMetaDataItemToMainApplication,
  getMainApplicationOrThrow,
  removeMetaDataItemFromMainApplication,
} = AndroidConfig.Manifest;

const GOOGLE_PAY_META_NAME = 'com.google.android.gms.wallet.api.enabled';

function setApplePayEntitlement(merchantIdentifiers, entitlements) {
  const key = 'com.apple.developer.in-app-payments';
  const merchants = entitlements[key] ?? [];
  const ids = Array.isArray(merchantIdentifiers)
    ? merchantIdentifiers
    : [merchantIdentifiers];

  for (const id of ids) {
    if (id && !merchants.includes(id)) {
      merchants.push(id);
    }
  }

  if (merchants.length) {
    entitlements[key] = merchants;
  }
  return entitlements;
}

function setGooglePayMetaData(enabled, modResults) {
  const mainApplication = getMainApplicationOrThrow(modResults);
  if (enabled) {
    addMetaDataItemToMainApplication(
      mainApplication,
      GOOGLE_PAY_META_NAME,
      'true'
    );
  } else {
    removeMetaDataItemFromMainApplication(
      mainApplication,
      GOOGLE_PAY_META_NAME
    );
  }
  return modResults;
}

const withPaymentsPlugin = (config, props = {}) => {
  const merchantIdentifier = props.merchantIdentifier;
  const enableGooglePay = props.enableGooglePay === true;

  let result = withEntitlementsPlist(config, (entitlementsConfig) => {
    entitlementsConfig.modResults = setApplePayEntitlement(
      merchantIdentifier,
      entitlementsConfig.modResults
    );
    return entitlementsConfig;
  });

  result = withAndroidManifest(result, (androidConfig) => {
    androidConfig.modResults = setGooglePayMetaData(
      enableGooglePay,
      androidConfig.modResults
    );
    return androidConfig;
  });

  return result;
};

module.exports = createRunOncePlugin(withPaymentsPlugin, pkg.name, pkg.version);
module.exports.setApplePayEntitlement = setApplePayEntitlement;
module.exports.setGooglePayMetaData = setGooglePayMetaData;
module.exports.withPaymentsPlugin = withPaymentsPlugin;
