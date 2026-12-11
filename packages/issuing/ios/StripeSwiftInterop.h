// Import this header instead of StripeReactNativeIssuing-Swift.h. The header
// imports React and PassKit and forward-declares STPIssuingCardEphemeralKeyProvider
// before the generated Swift header.

#import <React/RCTViewManager.h>
#import <PassKit/PassKit.h>

@protocol STPIssuingCardEphemeralKeyProvider;

#if __has_include(<StripeReactNativeIssuing/StripeReactNativeIssuing-Swift.h>)
#import <StripeReactNativeIssuing/StripeReactNativeIssuing-Swift.h>
#elif __has_include("StripeReactNativeIssuing-Swift.h")
#import "StripeReactNativeIssuing-Swift.h"
#endif
