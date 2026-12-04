# @stripe/react-native-payments

Payment APIs for Stripe React Native, including Platform Pay. There is no separate wallets package.

This package depends on `@stripe/react-native-core` and uses that package's platform floor. It does not define a second floor.

- iOS 15.0 or later
- Android `minSdkVersion` 24 or later
- React Native new architecture (TurboModules and Fabric)

This package re-exports `IOS_DEPLOYMENT_TARGET`, `ANDROID_MIN_SDK`, and `rejectDisabledNewArchitecture` from `@stripe/react-native-core`.

```tsx
import {
  ANDROID_MIN_SDK,
  IOS_DEPLOYMENT_TARGET,
  rejectDisabledNewArchitecture,
} from '@stripe/react-native-payments';
```

`rejectDisabledNewArchitecture(false)` throws. The message names `newArchEnabled=true` and `RCT_NEW_ARCH_ENABLED=1`. `rejectDisabledNewArchitecture(true)` returns without throwing.

Confirm, the payment sheet, Platform Pay, and the other payment methods still ship from `@stripe/stripe-react-native`.
