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
cd ios
pod install

# Xcode Cloud won't resolve Swift packages itself, so write the workspace's Package.resolved here.
xcodebuild -resolvePackageDependencies -workspace StripeConnectRN.xcworkspace -scheme StripeConnectRN
