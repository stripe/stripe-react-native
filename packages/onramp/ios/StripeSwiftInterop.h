// Import this header instead of StripeReactNativeOnramp-Swift.h so the
// generated header's protocol references and React imports resolve first.

@protocol STPAuthenticationContext;

#import <React/RCTBridgeModule.h>
#import <React/RCTVersion.h>
#import <React/RCTEventEmitter.h>

#if __has_include(<StripeReactNativeOnramp/StripeReactNativeOnramp-Swift.h>)
#import <StripeReactNativeOnramp/StripeReactNativeOnramp-Swift.h>
#elif __has_include("StripeReactNativeOnramp-Swift.h")
#import "StripeReactNativeOnramp-Swift.h"
#endif
