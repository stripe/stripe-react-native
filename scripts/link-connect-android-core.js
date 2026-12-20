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

const marker = ':stripe_react-native-core';
let contents = fs.readFileSync(settingsPath, 'utf8');
if (contents.includes(marker)) {
  console.log(`${settingsPath} already includes ${marker}`);
  process.exit(0);
}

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
fs.writeFileSync(settingsPath, contents);
console.log(`Included ${marker} in ${settingsPath}`);
