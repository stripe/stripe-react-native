#!/usr/bin/env node
/**
 * After Expo prebuild, include the workspace @stripe/react-native-core Android
 * project. Autolinking only adds @stripe/stripe-react-native, and the umbrella
 * Gradle project depends on :stripe_react-native-core.
 */
const fs = require('fs');
const path = require('path');

const appDir = path.resolve(process.argv[2] || 'example-stripe-connect');
const settingsPath = path.join(appDir, 'android', 'settings.gradle');
if (!fs.existsSync(settingsPath)) {
  console.error(`Missing ${settingsPath}. Run expo prebuild first.`);
  process.exit(1);
}

const coreMarker = ':stripe_react-native-core';
const paymentsMarker = ':stripe_react-native-payments';
const connectMarker = ':stripe_react-native-connect';
let contents = fs.readFileSync(settingsPath, 'utf8');
let changed = false;

if (!contents.includes(coreMarker)) {
  contents += `
// :stripe_stripe-react-native depends on :stripe_react-native-core. Autolinking
// only includes @stripe/stripe-react-native, so this app adds the workspace
// package itself.
def coreProjectPath = ':stripe_react-native-core'
if (settings.findProject(coreProjectPath) == null) {
    include coreProjectPath
    project(coreProjectPath).projectDir = new File(settingsDir, '../../packages/core/android')
}
`;
  changed = true;
}

if (!contents.includes(paymentsMarker)) {
  contents += `
// :stripe_stripe-react-native depends on :stripe_react-native-payments. Autolinking
// only includes @stripe/stripe-react-native, so this app adds the workspace
// package itself.
def paymentsProjectPath = ':stripe_react-native-payments'
if (settings.findProject(paymentsProjectPath) == null) {
    include paymentsProjectPath
    project(paymentsProjectPath).projectDir = new File(settingsDir, '../../packages/payments/android')
}
`;
  changed = true;
}

if (!contents.includes(connectMarker)) {
  contents += `
// :stripe_stripe-react-native depends on :stripe_react-native-connect. Autolinking
// only includes @stripe/stripe-react-native, so this app adds the workspace
// package itself.
def connectProjectPath = ':stripe_react-native-connect'
if (settings.findProject(connectProjectPath) == null) {
    include connectProjectPath
    project(connectProjectPath).projectDir = new File(settingsDir, '../../packages/connect/android')
}
`;
  changed = true;
}

if (!changed) {
  console.log(
    `${settingsPath} already includes ${coreMarker}, ${paymentsMarker} and ${connectMarker}`
  );
  process.exit(0);
}

fs.writeFileSync(settingsPath, contents);
console.log(
  `Included ${coreMarker}, ${paymentsMarker} and ${connectMarker} in ${settingsPath}`
);
