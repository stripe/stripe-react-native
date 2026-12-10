#!/bin/sh
# Xcode Cloud runs this after cloning. The iOS project isn't committed, so generate it here.
set -euo pipefail

export HOMEBREW_NO_AUTO_UPDATE=1
brew install node@22 cocoapods
export PATH="$(brew --prefix node@22)/bin:$PATH"
npm install -g yarn@1.22.22

cd "$CI_PRIMARY_REPOSITORY_PATH"
yarn install --frozen-lockfile

cd example-stripe-connect
yarn install --frozen-lockfile
npx expo prebuild --platform ios --no-install
# Prebuild replaces the whole ios folder, so bring these scripts back.
git checkout -- ios/ci_scripts
cd ios
pod install

# Xcode Cloud only builds Swift packages pinned in the workspace's Package.resolved.
mkdir -p StripeConnectRN.xcworkspace/xcshareddata/swiftpm
cp ci_scripts/Package.resolved StripeConnectRN.xcworkspace/xcshareddata/swiftpm/Package.resolved
