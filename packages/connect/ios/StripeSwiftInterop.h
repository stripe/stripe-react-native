// Import this header instead of StripeReactNativeConnect-Swift.h so the
// generated header's React imports resolve first.

#import <React/RCTBridgeModule.h>
#import <React/RCTVersion.h>
#import <React/RCTViewManager.h>

#if __has_include(<StripeReactNativeConnect/StripeReactNativeConnect-Swift.h>)
#import <StripeReactNativeConnect/StripeReactNativeConnect-Swift.h>
#elif __has_include("StripeReactNativeConnect-Swift.h")
#import "StripeReactNativeConnect-Swift.h"
#endif
